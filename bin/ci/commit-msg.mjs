#!/usr/bin/env node
/**
 * The tags a commit message carries (AGENTS.md, Testing & Bug Fixes):
 *
 *   - a subject starting with 🐛 names the test layer that missed the bug,
 *     `[missed-by: <layer>]`, one of the layers AGENTS.md lists;
 *   - every `[invariant: <id>]`, in any message, is a row of
 *     docs/INVARIANTS*.md.
 *
 * Usage:
 *   node bin/ci/commit-msg.mjs <message-file>   the commit-msg hook's
 *   node bin/ci/commit-msg.mjs --pr             CI's: $PR_TITLE, and for a
 *       pull request of one commit ($PR_COMMITS = 1) that commit's message
 *       too ($PR_HEAD_SHA), since a squash merge takes its subject
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TAG = /\[(missed-by|invariant):\s*([^\]]*)\]/g;
const BUG = /^(?:🐛|:bug:)/u;

/** The layers AGENTS.md names, from its `[missed-by: <layer>]` examples. */
export function knownLayers(agents) {
  return [...new Set([...agents.matchAll(/\[missed-by: ([\w-]+)\]/g)].map((m) => m[1]))];
}

/** The row ids of the invariant docs. */
export function invariantIds(docs) {
  return new Set(
    docs.flatMap((text) => [...text.matchAll(/^\|\s*([A-Z]+\d+)\s*\|/gm)].map((m) => m[1])),
  );
}

/** A message as git will keep it: no comment lines, nothing past the scissors. */
export function cleaned(message) {
  return message
    .split(/^# -+ >8 -+$/m)[0]
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
}

/** What is wrong with `message`, as sentences; empty when nothing is. */
export function problems(message, { layers, ids }) {
  const text = cleaned(message);
  const subject = text.split('\n')[0];
  // A tag quoted in backticks is being talked about, not carried.
  const tags = (part) =>
    [...part.replace(/`[^`\n]*`/g, '').matchAll(TAG)].map(([, kind, value]) => ({
      kind,
      values: value.split(',').map((v) => v.trim()),
    }));
  const found = [];
  if (BUG.test(subject) && !tags(subject).some((t) => t.kind === 'missed-by')) {
    found.push(
      `a 🐛 subject names the layer that missed the bug: [missed-by: <layer>], one of ${layers.join(', ')}`,
    );
  }
  for (const { kind, values } of tags(text)) {
    for (const value of values) {
      if (kind === 'missed-by' && !layers.includes(value)) {
        found.push(`[missed-by: ${value}] is no layer: one of ${layers.join(', ')} (AGENTS.md)`);
      }
      if (kind === 'invariant' && !ids.has(value)) {
        found.push(`[invariant: ${value}] is no row of docs/INVARIANTS*.md: cite one, or add it`);
      }
    }
  }
  return found;
}

export function rules(root) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const docs = fs
    .readdirSync(path.join(root, 'docs'))
    .filter((f) => /^INVARIANTS.*\.md$/.test(f))
    .map((f) => read(`docs/${f}`));
  return { layers: knownLayers(read('AGENTS.md')), ids: invariantIds(docs) };
}

/** The messages `--pr` judges, from the workflow's environment. */
export function pullRequestMessages(env, commitMessage) {
  if (!env.PR_TITLE) throw new Error('--pr needs $PR_TITLE');
  const messages = [['the pull request title', env.PR_TITLE]];
  if (env.PR_COMMITS === '1') {
    messages.push(['its only commit', commitMessage(env.PR_HEAD_SHA)]);
  }
  return messages;
}

function fetchedMessage(root) {
  return (sha) => {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    if (!/^[0-9a-f]{40,64}$/.test(sha ?? '')) throw new Error('--pr needs $PR_HEAD_SHA');
    // CI checks out the merge commit alone.
    git('fetch', '--quiet', '--depth=1', 'origin', sha);
    return git('log', '-1', '--format=%B', sha);
  };
}

function main(argv) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  if (!argv[0]) {
    console.error('usage: node bin/ci/commit-msg.mjs <message-file> | --pr');
    return 2;
  }
  const messages =
    argv[0] === '--pr'
      ? pullRequestMessages(process.env, fetchedMessage(root))
      : [['the commit message', fs.readFileSync(argv[0], 'utf8')]];
  const against = rules(root);
  let failed = 0;
  for (const [what, message] of messages) {
    for (const problem of problems(message, against)) {
      console.error(`commit-msg: ${what}: ${problem}`);
      failed = 1;
    }
  }
  return failed;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  process.exitCode = main(process.argv.slice(2));
}
