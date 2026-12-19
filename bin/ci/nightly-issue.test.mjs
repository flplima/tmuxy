import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'nightly-issue');
const TITLE = 'Nightly tmux version matrix is failing';

/**
 * Minimal stub `gh` backed by a JSON file, handling the exact subcommands
 * `bin/ci/nightly-issue` invokes (`label create`, `issue list`, `issue create`,
 * `issue view`, `issue comment`, `issue close`).
 */
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const statePath = process.env.FAKE_GH_STATE;
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : { next: 1, issues: [] };
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const jqRun = (data, expr) =>
  execFileSync('jq', ['-r', expr], { input: JSON.stringify(data), encoding: 'utf8', env: process.env });

if (args[0] === 'label' && args[1] === 'create') process.exit(0);
if (args[0] === 'issue' && args[1] === 'list') {
  const open = state.issues.filter((i) => i.state === 'open');
  process.stdout.write(jqRun(open, flag('--jq') || '.'));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'create') {
  const issue = { number: state.next++, state: 'open', title: flag('--title'), body: flag('--body'), comments: [] };
  state.issues.push(issue);
  save();
  console.log('https://example.test/issues/' + issue.number);
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'view') {
  const issue = state.issues.find((i) => i.number === Number(args[2]));
  process.stdout.write(jqRun({ body: issue.body, comments: issue.comments }, flag('--jq') || '.'));
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'comment') {
  const issue = state.issues.find((i) => i.number === Number(args[2]));
  issue.comments.push({ body: flag('--body') });
  save();
  process.exit(0);
}
if (args[0] === 'issue' && args[1] === 'close') {
  const issue = state.issues.find((i) => i.number === Number(args[2]));
  if (flag('--comment')) issue.comments.push({ body: flag('--comment') });
  issue.state = 'closed';
  save();
  process.exit(0);
}
console.error('unexpected gh args:', args);
process.exit(1);
`;

function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'nightly-issue-'));
  const ghPath = join(dir, 'gh');
  const statePath = join(dir, 'state.json');
  writeFileSync(ghPath, FAKE_GH);
  chmodSync(ghPath, 0o755);

  const run = (verb, runUrl, extraEnv = {}) =>
    execFileSync(SCRIPT, [verb, TITLE], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        FAKE_GH_STATE: statePath,
        RUN_URL: runUrl,
        GITHUB_SHA: 'deadbeef',
        ...extraEnv,
      },
    });

  const readState = () => JSON.parse(readFileSync(statePath, 'utf8'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  return { run, readState, cleanup };
}

describe('bin/ci/nightly-issue', () => {
  it('requires three consecutive green nights before auto-closing an open issue', () => {
    const h = harness();
    try {
      h.run('report', 'https://example.test/runs/1', {
        BODY: 'failed\nRun: https://example.test/runs/1',
      });
      expect(h.readState().issues[0].state).toBe('open');

      h.run('resolve', 'https://example.test/runs/2');
      expect(h.readState().issues[0].state).toBe('open');

      h.run('resolve', 'https://example.test/runs/3');
      expect(h.readState().issues[0].state).toBe('open');

      h.run('resolve', 'https://example.test/runs/4');
      expect(h.readState().issues[0].state).toBe('closed');
      expect(h.readState().issues[0].comments.at(-1).body).toContain('3/3 consecutive green runs');
    } finally {
      h.cleanup();
    }
  });

  it('resets the green streak when a failure report lands in between', () => {
    const h = harness();
    try {
      h.run('report', 'https://example.test/runs/1', {
        BODY: 'fail 1\nRun: https://example.test/runs/1',
      });
      h.run('resolve', 'https://example.test/runs/2');
      h.run('resolve', 'https://example.test/runs/3');
      expect(h.readState().issues[0].state).toBe('open');

      // A failing night resets the streak back to 0.
      h.run('report', 'https://example.test/runs/4', {
        BODY: 'fail 2\nRun: https://example.test/runs/4',
      });
      h.run('resolve', 'https://example.test/runs/5');
      h.run('resolve', 'https://example.test/runs/6');
      expect(h.readState().issues[0].state).toBe('open');

      h.run('resolve', 'https://example.test/runs/7');
      expect(h.readState().issues[0].state).toBe('closed');
    } finally {
      h.cleanup();
    }
  });

  it('does not double-count a re-run with the same RUN_URL and honours GREEN_REQUIRED=1', () => {
    const h = harness();
    try {
      h.run('report', 'https://example.test/runs/1', {
        BODY: 'fail\nRun: https://example.test/runs/1',
      });
      // Same run as report stays open without recording a green comment.
      h.run('resolve', 'https://example.test/runs/1');
      expect(h.readState().issues[0].comments).toHaveLength(0);

      // Re-running resolve with the same RUN_URL counts only once.
      h.run('resolve', 'https://example.test/runs/2');
      h.run('resolve', 'https://example.test/runs/2');
      expect(h.readState().issues[0].comments).toHaveLength(1);
      expect(h.readState().issues[0].state).toBe('open');

      // Explicit override closes after one additional green run.
      h.run('resolve', 'https://example.test/runs/3', { GREEN_REQUIRED: '1' });
      expect(h.readState().issues[0].state).toBe('closed');
    } finally {
      h.cleanup();
    }
  });
});
