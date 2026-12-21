/** `bin/lint-gate check-sha`: a commit is judged by its own files. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const GATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lint-gate');

let repo;
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: repo,
    env,
    encoding: 'utf8',
  }).trim();

function commit(gate, files) {
  fs.mkdirSync(path.join(repo, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'bin/lint-gate'), gate, { mode: 0o755 });
  for (const file of files) fs.writeFileSync(path.join(repo, file), '');
  git('add', 'bin/lint-gate', ...files);
  git('commit', '-q', '-m', 'x');
  return git('rev-parse', 'HEAD');
}

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-gate-'));
  git('init', '-q');
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

describe('lint-gate check-sha', () => {
  it('lists the files of the commit it checks, not of the checkout being pushed', () => {
    // The lower commit's gate only lists what git tracks where it runs.
    const lower = commit('#!/usr/bin/env bash\ncd "$(dirname "$0")/.."\ngit ls-files\n', [
      'lower.txt',
    ]);
    commit(fs.readFileSync(GATE, 'utf8'), ['upper.txt']);

    // As a push from a linked worktree runs its hook: with GIT_DIR set.
    const listed = execFileSync('bash', ['bin/lint-gate', 'check-sha', lower], {
      cwd: repo,
      env: { ...env, GIT_DIR: path.join(repo, '.git') },
      encoding: 'utf8',
    });

    expect(listed).toContain('lower.txt');
    expect(listed).not.toContain('upper.txt');
  });
});
