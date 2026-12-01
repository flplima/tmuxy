import fs from 'node:fs';
import path from 'node:path';
import { blankStringsAndComments } from './complexity.mjs';
import { listFiles } from './list-files.mjs';

/**
 * A ratchet on blind waits in the test suite.
 *
 * A sleep — `delay(n)`, or a raw `await new Promise((r) => setTimeout(r, n))` —
 * waits for a number someone measured on their own laptop. A CI runner is
 * slower, so the wait that was generous here is short there, and the test
 * fails for a reason it cannot report — the whole class of flake that "it
 * passed locally" cannot rule out. `waitForCondition` has no such failure
 * mode: a condition that holds is observed the moment it holds, and one that
 * never holds fails with a description.
 *
 * Converting all of them at once is not realistic, so the count is pinned
 * instead. The ceiling may only be lowered — when a conversion lands, drop the
 * number in the same commit. It is not a budget to spend; a new test that
 * needs a wait uses `waitForCondition`, which this check does not count.
 *
 * A JavaScript sleep is legitimate, and not counted, in two places: as the
 * interval of a poll loop (inside a `while`/`do` loop, a counted `for` loop
 * that `break`s or `return`s on the condition or tests it in its header, or the
 * predicate a `waitForCondition`, `waitUntil` or `settled` keeps calling), and
 * as a sub-100ms beat between the parts of one input gesture (keyboard.down →
 * press → up), where there is no observable state between the halves to wait
 * on.
 *
 * Two more kinds are counted whole, poll intervals included: a shell `sleep` in
 * the CLI suite, and `thread::sleep` / `tokio::time::sleep` in Rust test code
 * (a test file, or a `#[cfg(test)]` module). A new wait there goes through a
 * helper that already polls.
 */
export const BLIND_WAIT_CEILING = {
  // Shared machinery. A blind wait here is multiplied by every test that calls
  // the helper, so this is the number that matters most.
  'tests/helpers': 0,
  // Test bodies. Each one affects a single test. The fourth is the last-pane
  // test's wait past MIN_HEALTHY_RUN, a server rule with no event to wait on.
  tests: 4,
  // Stories over real tmux wait on it instead (src/stories/tmuxBarrier.ts).
  'v86 stories': 0,
  stories: 14,
  // Shell sleeps the CLI suite's scripts run, as a pane's program or a slow
  // stub as much as a wait.
  'tests/cli shell sleeps': 6,
  'Rust test sleeps': 32,
};

/** The source with comments and string/template literals blanked out, offsets kept. */
function codeOnly(content) {
  let out = '';
  let i = 0;
  while (i < content.length) {
    const c = content[i];
    const next = content[i + 1];
    let end = i + 1;
    if (c === '/' && next === '/') {
      end = content.indexOf('\n', i);
      if (end === -1) end = content.length;
    } else if (c === '/' && next === '*') {
      end = content.indexOf('*/', i + 2);
      end = end === -1 ? content.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      end = i + 1;
      while (end < content.length && content[end] !== c) end += content[end] === '\\' ? 2 : 1;
      end += 1;
    } else {
      out += c;
      i += 1;
      continue;
    }
    // Keep the quotes so a blanked string still reads as an argument.
    const span = content.slice(i, end);
    out +=
      c === '/' ? span.replace(/[^\n]/g, ' ') : c + span.slice(1, -1).replace(/[^\n]/g, ' ') + c;
    i = end;
  }
  return out;
}

/** Ranges [open, close] of every loop body that polls a condition. */
function pollLoopBodies(code) {
  const closeOf = new Map();
  const stack = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') stack.push(i);
    else if (code[i] === '}' && stack.length) closeOf.set(stack.pop(), i);
  }

  const bodies = [];
  for (const [open, close] of closeOf) {
    const before = code.slice(0, open).trimEnd();
    if (/\bdo$/.test(before)) {
      bodies.push([open, close]);
      continue;
    }
    // The predicate `waitForCondition(page, async () => { … })` polls, and
    // those of `waitUntil` and `settled`.
    if (
      /\b(?:waitForCondition\(\s*[\w.]+\s*,|waitUntil\(|settled\()\s*(?:async\s*)?\(\s*\)\s*=>$/.test(
        before,
      )
    ) {
      bodies.push([open, close]);
      continue;
    }
    if (!before.endsWith(')')) continue;
    let depth = 0;
    let paren = before.length - 1;
    for (; paren >= 0; paren--) {
      if (before[paren] === ')') depth++;
      else if (before[paren] === '(' && --depth === 0) break;
    }
    const keyword = before
      .slice(0, paren)
      .trimEnd()
      .match(/\b(while|for)$/)?.[1];
    if (keyword === 'while') {
      bodies.push([open, close]);
    } else if (keyword === 'for') {
      const header = before.slice(paren);
      const body = code.slice(open, close);
      // A condition beside the count in the header (`i < 50 && !ready`) ends
      // the loop the way a `break` on it would.
      const condition = header.split(';')[1] ?? '';
      const polls = /\b(break|return)\b/.test(body) || /&&|\|\|/.test(condition);
      if (!/\b(of|in)\b/.test(header) && polls) bodies.push([open, close]);
    }
  }
  return bodies;
}

export function countBlindWaits(content) {
  const code = codeOnly(content);
  const polls = pollLoopBodies(code);
  const sleeps =
    /(?<![\w.])(?<!function\s+)delay\s*\(\s*([^),]*)|await\s+new\s+Promise\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*setTimeout\s*\(\s*\2\s*,\s*([^),]*)/g;
  let count = 0;
  for (const match of code.matchAll(sleeps)) {
    const duration = (match[1] ?? match[3]).trim();
    if (/^\d+$/.test(duration) && Number(duration) < 100) continue;
    if (polls.some(([open, close]) => match.index > open && match.index < close)) continue;
    count++;
  }
  return count;
}

/** Shell `sleep N` (or `'sleep', 'N'`) outside a comment line. */
export function countShellSleeps(content) {
  const code = content.replace(/^\s*(\/\/|\/?\*|#).*$/gm, '');
  return code.match(/\bsleep(?:\s+|['"]\s*,\s*)["']?\.?[\d$]/g)?.length ?? 0;
}

const RUST_TEST_FILE = /(^|\/)tests?\/|(^|\/|_)tests?(_[a-z0-9_]+)?\.rs$/;
const RUST_TEST_MODULE =
  /#\[cfg\((?:all\()?test\b[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?mod\s+\w+\s*\{/g;

/** The code from the `{` at `open` to the brace that closes it. */
function braced(code, open) {
  let depth = 0;
  let i = open;
  for (; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) break;
  }
  return code.slice(open, i);
}

/** `sleep(…)` calls in the test code of the Rust file at `relPath`. */
export function countRustTestSleeps(relPath, content) {
  const code = blankStringsAndComments(content);
  const tests = RUST_TEST_FILE.test(relPath)
    ? [code]
    : [...code.matchAll(RUST_TEST_MODULE)].map((m) => braced(code, m.index + m[0].length - 1));
  // A method (`host.sleep(…)`) and a definition are not the clock's sleep.
  const calls = /(?<![.\w])(?<!fn\s+)sleep\s*\(/g;
  return tests.reduce((sum, part) => sum + (part.match(calls)?.length ?? 0), 0);
}

function countAll(root) {
  const counts = Object.fromEntries(Object.keys(BLIND_WAIT_CEILING).map((k) => [k, 0]));
  const read = (file) => fs.readFileSync(file, 'utf8');
  const under = (dir, exts) =>
    listFiles(path.join(root, dir), exts).filter((f) => !f.includes(`${path.sep}node_modules`));
  const helperDir = path.join(root, 'tests/helpers');

  for (const file of under('tests', new Set(['.js']))) {
    const bucket = file.startsWith(helperDir) ? 'tests/helpers' : 'tests';
    counts[bucket] += countBlindWaits(read(file));
  }

  for (const file of under('packages/tmuxy-ui/src/stories', new Set(['.ts', '.tsx']))) {
    const content = read(file);
    const v86 = /tags:\s*\[[^\]]*'v86'|^\/\/ v86 helpers/m.test(content);
    counts[v86 ? 'v86 stories' : 'stories'] += countBlindWaits(content);
  }

  // Every file: the mocks are shell scripts without an extension.
  for (const file of under('tests/cli')) {
    counts['tests/cli shell sleeps'] += countShellSleeps(read(file));
  }

  for (const crate of fs.readdirSync(path.join(root, 'packages'))) {
    if (!/^tmuxy-(core|server|verbs|tauri-app|wasm)$/.test(crate)) continue;
    for (const dir of ['src', 'tests']) {
      const full = `packages/${crate}/${dir}`;
      if (!fs.existsSync(path.join(root, full))) continue;
      for (const file of under(full, new Set(['.rs']))) {
        const rel = path.relative(root, file).replaceAll(path.sep, '/');
        counts['Rust test sleeps'] += countRustTestSleeps(rel, read(file));
      }
    }
  }
  return counts;
}

/**
 * A file's one-read assertion ceiling (`unsettledExpects`, which ESLint
 * enforces on the files it reads) goes with the file.
 */
function checkUnsettledExpectFiles(root, addError) {
  const ratchets = JSON.parse(fs.readFileSync(path.join(root, 'bin/ci/ratchets.json'), 'utf8'));
  for (const file of Object.keys(ratchets.unsettledExpects ?? {})) {
    if (fs.existsSync(path.join(root, file))) continue;
    addError(
      `[tests] bin/ci/ratchets.json allows one-read assertions in ${file}, which is gone: ` +
        'remove its unsettledExpects entry.',
    );
  }
}

export function checkBlindWaitRatchet(root, addError) {
  checkUnsettledExpectFiles(root, addError);
  const counts = countAll(root);
  for (const [bucket, ceiling] of Object.entries(BLIND_WAIT_CEILING)) {
    const count = counts[bucket];
    if (count > ceiling) {
      addError(
        `[tests] ${count} blind waits in ${bucket} exceeds the ceiling of ${ceiling}. ` +
          'Wait for the event instead (waitUntil in tests and Rust poll helpers, waitFor in ' +
          'stories) — see BLIND_WAIT_CEILING in bin/ci/blind-waits.mjs.',
      );
    } else if (count < ceiling) {
      addError(
        `[tests] ${count} blind waits in ${bucket} is below the ceiling of ${ceiling}. ` +
          `Lower BLIND_WAIT_CEILING['${bucket}'] to ${count} in bin/ci/blind-waits.mjs so the ` +
          'ratchet holds the ground this commit just gained.',
      );
    }
  }
}
