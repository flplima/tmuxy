#!/usr/bin/env node
/**
 * Three things shellcheck passes that have broken a release or a Mac:
 *
 * - under `set -u`, `"${list[@]}"` of an empty array is an unbound variable to
 *   the bash 3.2 macOS ships (and to nothing CI's bash 5 runs), so an array
 *   that can be empty is written `${list[@]+"${list[@]}"}`. An array whose
 *   every assignment is a literal with an element in it cannot be empty, and
 *   needs no guard;
 * - under `pipefail`, `writer | grep -q` fails on a match: grep leaves as soon
 *   as it has one, and the writer dies of SIGPIPE. Give grep the text
 *   (`<<<"$text"`, a file) or let it read to the end (`| grep … >/dev/null`);
 * - on macOS's bash 3.2, a prefix `IFS=…` on a simple command with `< <(…)`
 *   applies inside the process substitution too (so `IFS='|' read … < <(cmd)`
 *   breaks word-splitting inside `cmd`). Capture the output first and split
 *   with a here-string (`out=$(cmd); IFS='|' read … <<<"$out"`), or attach
 *   `< <(…)` to a `while … done` loop.
 *
 * A sourced file runs under the options of whatever sources it. The workflows'
 * `run:` blocks are held to the second rule.
 *
 * Usage: bin/lint-gate check shell-traps
 *   (the NUL-separated list of shell scripts on stdin)
 */
import fs from 'node:fs';
import path from 'node:path';
import { maskShell } from './shell-mask.mjs';
import { workflowFiles } from './workflow-pins.mjs';

const SOURCE = /^[ \t]*(?:source|\.)[ \t]+(\S.*?)[ \t]*$/gm;
/** Every expansion of a whole array with no `-`, `+`, `=` or `?` to guard it. */
const ARRAY = /\$\{([A-Za-z_]\w*)\[[@*]\](?!:?[-+=?])/g;
/** Arrays bash itself fills. */
const BUILTIN = new Set(['BASH_SOURCE', 'BASH_REMATCH', 'BASH_VERSINFO', 'FUNCNAME', 'PIPESTATUS']);
const PIPED_GREP =
  /(?<![|>])\|(?!\|)&?(?:\s|\\\n)*(?:\w+=\S*\s+)*(?:command\s+)?[ef]?grep(?![\w-])((?:\\\n|[^|;&\n)])*)/g;
const QUIET = /(?:^|\s)(?:-[A-Za-z]*q[A-Za-z]*|--quiet|--silent)(?=\s|$)/;
const IFS_PROC_SUB =
  /(?:^|[;&|(\n]|\b(?:while|until|if|then|elif|else|do)\b)[ \t]*(?:\w+=\S*[ \t]+)*IFS=\S*[ \t]+(?:\\\n|[^;\n|&])+<\s*<\(/g;

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

/** `nounset` and `pipefail`, as the script's own `set` lines turn them on. */
export function shellOptions(code) {
  const sets = [...code.matchAll(/(?:^|[;&|{]|\bthen\b)[ \t]*set[ \t]+([^\n;&|]*)/gm)].map(
    (match) => ` ${match[1]}`,
  );
  return {
    nounset: sets.some((s) => /\s-(?:[a-zA-Z]*u|[a-zA-Z]*o[ \t]+nounset)/.test(s)),
    pipefail: sets.some((s) => /\s-[a-zA-Z]*o[ \t]+pipefail/.test(s)),
  };
}

/** The lines of `code` that pipe into a `grep` that stops at its first match. */
export function quietGreps(code) {
  return [...code.matchAll(PIPED_GREP)]
    .filter((match) => QUIET.test(match[1]))
    .map((match) => lineAt(code, match.index));
}

/** The lines of `code` where a prefix `IFS=…` leaks into `< <(…)` on bash 3.2. */
export function ifsProcessSubs(code) {
  return [...code.matchAll(IFS_PROC_SUB)].map((match) =>
    lineAt(code, match.index + match[0].indexOf('IFS=')),
  );
}

/** The elements of the array literal opening at `start`, as the source has them. */
function elements({ code, source }, start) {
  let depth = 1;
  let end = start;
  for (; end < code.length && depth > 0; end++) {
    if (code[end] === '(') depth++;
    if (code[end] === ')') depth--;
  }
  return [...code.slice(start, end - 1).matchAll(/\S+/g)].map((m) =>
    source.slice(start + m.index, start + m.index + m[0].length),
  );
}

/** One element that is there whatever the variables hold. */
const certain = (element) => /^[^$]/.test(element) && !/\[[@*]\]|\$@/.test(element);

/** Whether `name` can be empty, going by every place `scripts` fill it. */
function canBeEmpty(name, scripts) {
  let assigned = false;
  for (const script of scripts) {
    const filled = new RegExp(`\\b(?:mapfile|readarray|read)\\b[^\\n;|]*[ \\t]${name}\\b`);
    if (filled.test(script.code)) return true;
    for (const match of script.code.matchAll(new RegExp(`(?<![\\w$])${name}=\\(`, 'g'))) {
      assigned = true;
      if (!elements(script, match.index + match[0].length).some(certain)) return true;
    }
  }
  return !assigned;
}

/** The scripts each script sources, and those that source it, by file name. */
function sourceGraph(scripts) {
  const named = new Map();
  for (const script of scripts) {
    const name = path.basename(script.file);
    named.set(name, [...(named.get(name) ?? []), script]);
  }
  for (const script of scripts) {
    for (const match of script.source.matchAll(SOURCE)) {
      const target = match[1].replace(/["']/g, '').split(/\s/)[0].split('/').at(-1);
      for (const sourced of named.get(target) ?? []) {
        script.sources.add(sourced);
        sourced.sourcedBy.add(script);
      }
    }
  }
}

/** `script` and everything reachable from it along `edges`. */
function reachable(script, edges) {
  const seen = new Set([script]);
  for (const each of seen) for (const next of edges(each)) seen.add(next);
  return [...seen];
}

/**
 * `[file, line, problem]` for each trap in `files`, a list of
 * `{ file, source }` that is read together, so `source` can be followed.
 */
export function shellTraps(files) {
  const scripts = files.map(({ file, source }) => {
    const { code, balanced } = maskShell(source);
    return {
      file,
      source,
      code,
      balanced,
      own: shellOptions(code),
      sources: new Set(),
      sourcedBy: new Set(),
    };
  });
  sourceGraph(scripts);

  const problems = [];
  for (const script of scripts) {
    if (!script.balanced) {
      problems.push([
        script.file,
        1,
        'a quote or $( never closes: bin/ci/shell-mask.mjs misread it',
      ]);
      continue;
    }
    const under = reachable(script, (s) => s.sourcedBy);
    const together = reachable(script, (s) => [...s.sources, ...s.sourcedBy]);
    if (under.some((s) => s.own.nounset)) {
      for (const match of script.code.matchAll(ARRAY)) {
        const name = match[1];
        // Inside its own guard: `${list[@]+"${list[@]}"}`.
        const before = script.code.slice(0, match.index);
        const guarded = new RegExp(`\\$\\{${name}\\[[@*]\\]:?\\+[^{}\\n]*$`).test(before);
        if (guarded || BUILTIN.has(name) || !canBeEmpty(name, together)) continue;
        problems.push([
          script.file,
          lineAt(script.code, match.index),
          `\${${name}[@]} can be empty under set -u (bash 3.2): write \${${name}[@]+"\${${name}[@]}"}`,
        ]);
      }
    }
    if (under.some((s) => s.own.pipefail)) {
      for (const line of quietGreps(script.code)) {
        problems.push([script.file, line, GREP_PROBLEM]);
      }
    }
    for (const line of ifsProcessSubs(script.code)) {
      problems.push([script.file, line, IFS_PROC_SUB_PROBLEM]);
    }
  }
  return problems;
}

const GREP_PROBLEM =
  '| grep -q under pipefail fails on SIGPIPE: use <<<"$text", a file, or grep … >/dev/null';
const IFS_PROC_SUB_PROBLEM =
  'IFS=… on a command with < <(…) leaks IFS into the process substitution on bash 3.2: capture output first and use <<<"$out"';

/** `{ line, script }` for each `run:` of a workflow, `line` where its text starts. */
export function runBlocks(content) {
  const lines = content.split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s*(?:- )?)run:\s*(.*)$/.exec(lines[i]);
    if (!match) continue;
    // The step's own keys, which is where `shell:` sits.
    let from = i;
    while (from > 0 && !/^\s*- /.test(lines[from])) from--;
    let to = i + 1;
    const indent = match[1].length;
    while (to < lines.length && (!lines[to].trim() || lines[to].search(/\S/) > indent)) to++;
    const block = /^[|>][+-]?$/.test(match[2]);
    let end = to;
    while (end < lines.length && !/^\s*- |^ {0,4}\S/.test(lines[end])) end++;
    blocks.push({
      line: block ? i + 2 : i + 1,
      script: block ? lines.slice(i + 1, to).join('\n') : match[2],
      bash: lines.slice(from, end).some((l) => /^\s*(?:- )?shell:\s*bash\s*$/.test(l)),
    });
  }
  return blocks;
}

/** The second rule over the workflows: `shell: bash` is `bash -eo pipefail`. */
export function workflowTraps(file, content) {
  return runBlocks(content).flatMap(({ line, script, bash }) => {
    const { code } = maskShell(script);
    if (!bash && !shellOptions(code).pipefail) return [];
    return quietGreps(code).map((at) => [file, line + at - 1, GREP_PROBLEM]);
  });
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const listed = fs.readFileSync(0, 'utf8').split('\0').filter(Boolean);
  if (listed.length === 0) {
    console.error('no shell scripts on stdin: run bin/lint-gate check shell-traps');
    process.exit(2);
  }
  const problems = [
    ...shellTraps(listed.map((file) => ({ file, source: read(file) }))),
    ...workflowFiles(root).flatMap((file) => workflowTraps(file, read(file))),
  ];
  for (const [file, line, problem] of problems) console.error(`${file}:${line}: ${problem}`);
  if (problems.length) process.exit(1);
  console.log(`shell traps: none in ${listed.length} scripts and the workflows`);
}
