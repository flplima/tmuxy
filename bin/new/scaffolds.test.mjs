// Each scaffold, run into a copy of the tree: what it writes passes the policy
// check, and the tests it generated for itself.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newOption } from './option.mjs';
import { newVerb } from './verb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOT_MCP = 'no: a scaffold test';

let copy;

/** The environment without anything that points at the caller's tmux or repository. */
const env = () => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(TMUX|GIT_|VITEST)/.test(name)),
  ),
  TMUX_TMPDIR: copy,
});

const run = (command, args) =>
  spawnSync(command, args, { cwd: copy, env: env(), encoding: 'utf8' });
const git = (...args) => execFileSync('git', args, { cwd: copy, env: env() });
const read = (rel) => fs.readFileSync(path.join(copy, rel), 'utf8');

beforeAll(() => {
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-scaffold-'));
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  for (const file of files.split('\0').filter(Boolean)) {
    const from = path.join(ROOT, file);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    fs.cpSync(from, path.join(copy, file), { recursive: true, verbatimSymlinks: true });
  }
  for (const dir of ['node_modules', 'packages/tmuxy-ui/node_modules']) {
    if (!fs.existsSync(path.join(ROOT, dir))) continue;
    fs.rmSync(path.join(copy, dir), { recursive: true, force: true });
    fs.symlinkSync(fs.realpathSync(path.join(ROOT, dir)), path.join(copy, dir));
  }
  git('init', '--quiet');
}, 120_000);

afterAll(() => fs.rmSync(copy, { recursive: true, force: true }));

describe('the scaffolds', () => {
  it('write verbs and an option that pass the policy check and their own tests', () => {
    // Two of one noun: the second shares the helpers the first one added.
    for (const [noun, verb] of [
      ['pane', 'scaffolded'],
      ['pane', 'scaffolded-too'],
      ['tab', 'scaffolded'],
    ]) {
      newVerb(copy, [noun, verb], { title: 'A scaffolded verb', mcp: NOT_MCP });
    }
    newOption(copy, ['scaffolded'], { default: 'on', title: 'A scaffolded option' });

    expect(read('packages/tmuxy-core/assets/tmuxy.defaults.conf')).toContain(
      'set -g @tmuxy-scaffolded on\n',
    );
    expect(read('docs/wiki/Configuration.md')).toContain('| `@tmuxy-scaffolded` | `on` |');
    expect(read('packages/tmuxy-cli/bin/tmuxy/_contract').match(/^_verb_args\(\)/gm)).toHaveLength(
      1,
    );

    git('add', '-A');
    const policy = run('node', ['bin/ci/policy.mjs']);
    // stderr also carries warnings (files near the size cap): it says why only
    // when the check failed.
    expect(policy.status, policy.stderr).toBe(0);

    const tests = run('node', [
      path.join(ROOT, 'node_modules/jest/bin/jest.js'),
      '--config',
      'tests/cli/jest.config.js',
      'cli-pane-scaffolded',
      'cli-tab-scaffolded',
      'cli-option-scaffolded',
      'cli-help',
    ]);
    expect(tests.status, tests.stderr).toBe(0);
    expect(tests.stderr).toContain('Test Suites: 5 passed');
  }, 120_000);

  it('refuse an undecided or unknown MCP cell, a taken name, and write nothing', () => {
    const flags = { title: 'A verb', mcp: NOT_MCP };
    const before = read('packages/tmuxy-cli/bin/tmuxy/cli-pane.sh');
    expect(() => newVerb(copy, ['pane', 'other'], { ...flags, mcp: '—' })).toThrow('--mcp');
    expect(() => newVerb(copy, ['pane', 'other'], { ...flags, mcp: 'pane_nope' })).toThrow(
      'neither',
    );
    expect(() => newVerb(copy, ['pane', 'kill'], flags)).toThrow('already exists');
    expect(() => newVerb(copy, ['nav', 'other'], flags)).toThrow('the noun is one of');
    expect(() => newOption(copy, ['blur'], { default: 'on', title: 'Blur' })).toThrow(
      'already exists',
    );
    expect(() => newOption(copy, ['new-one'], { default: 'a;b', title: 'No' })).toThrow(
      '--default',
    );
    expect(read('packages/tmuxy-cli/bin/tmuxy/cli-pane.sh')).toBe(before);
  });
});
