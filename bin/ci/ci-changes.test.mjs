import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decide, globMatches, macosBranches, testedCommit, workflowFilter } from './ci-changes.mjs';

const EVERYTHING = {
  desktop: true,
  v86: true,
  'macos-rust': true,
  audit: true,
  'nightly-e2e': true,
};

describe('which CI jobs a push can skip', () => {
  it('runs everything when the base cannot be reached', () => {
    expect(decide(null)).toEqual(EVERYTHING);
  });

  it('runs everything when the rules themselves changed', () => {
    expect(decide(['bin/ci/ci-changes.mjs'])).toEqual(EVERYTHING);
  });

  it('a prose-only push skips the desktop and v86 jobs, and triggers nothing', () => {
    expect(decide(['docs/TESTS.md', 'README.md', '.agents/skills/x/SKILL.md'])).toEqual({
      desktop: false,
      v86: false,
      'macos-rust': false,
      audit: false,
      'nightly-e2e': false,
    });
  });

  it('the marketing clips and video run no gated job', () => {
    expect(decide(['marketing/video/src/scene.js', 'marketing/proof/take.sh'])).toMatchObject({
      desktop: false,
      v86: false,
    });
  });

  it('a web E2E suite or helper adds the nightly tier; app code, the CLI and desktop suites do not', () => {
    for (const file of [
      'tests/4-session-connectivity-multi.test.js',
      'tests/helpers/browser.js',
      'tests/e2e-suites.json',
      'bin/ci/e2e-plan.mjs',
    ]) {
      expect(decide([file]), file).toMatchObject({ 'nightly-e2e': true });
    }
    for (const file of [
      'tests/tauri/tauri-app-ipc.test.js',
      'tests/cli/pane.test.sh',
      'packages/tmuxy-ui/src/components/SessionMenu.tsx',
    ]) {
      expect(decide([file]), file).toMatchObject({ 'nightly-e2e': false });
    }
  });

  it('a UI component change runs both, a story-only change only the v86 probe', () => {
    expect(decide(['packages/tmuxy-ui/src/components/SessionMenu.tsx'])).toMatchObject({
      desktop: true,
      v86: true,
    });
    expect(decide(['packages/tmuxy-ui/src/stories/TabActions.stories.tsx'])).toMatchObject({
      desktop: false,
      v86: true,
    });
  });

  it('a server change runs the desktop job (it links the server) but not the v86 probe', () => {
    expect(decide(['packages/tmuxy-server/src/sse.rs'])).toMatchObject({
      desktop: true,
      v86: false,
    });
  });

  // The desktop binary links tmuxy-verbs (through tmuxy-server), and the v86
  // guest ships it as its own binary.
  it('a verb change runs both', () => {
    expect(decide(['packages/tmuxy-verbs/src/group_cli.rs'])).toMatchObject({
      desktop: true,
      v86: true,
    });
  });

  it('a web E2E suite runs neither, the desktop suites run the desktop job', () => {
    expect(decide(['tests/4-session-connectivity-multi.test.js'])).toMatchObject({
      desktop: false,
      v86: false,
    });
    expect(decide(['tests/tauri/tauri-app-ipc.test.js'])).toMatchObject({ desktop: true });
    expect(decide(['tests/helpers/browser.js'])).toMatchObject({ desktop: true });
  });

  it('the CLI and the shipped confs are baked into both', () => {
    for (const file of [
      'packages/tmuxy-cli/bin/tmuxy-cli',
      'packages/tmuxy-cli/bin/tmuxy/float-create',
      'packages/tmuxy-core/assets/tmuxy.conf',
    ]) {
      expect(decide([file]), file).toMatchObject({ desktop: true, v86: true });
    }
  });

  it('a file no rule names runs everything skippable', () => {
    expect(decide(['Cargo.toml', 'some/new/place.rs'])).toMatchObject({
      desktop: true,
      v86: true,
    });
  });

  it('one relevant file among irrelevant ones is enough to run a job', () => {
    expect(decide(['docs/TESTS.md', 'packages/tmuxy-wasm/src/lib.rs'])).toMatchObject({
      desktop: false,
      v86: true,
    });
  });

  it('a lockfile triggers the audit; the macOS cargo test follows its own list', () => {
    expect(decide(['package-lock.json'])).toMatchObject({ audit: true, 'macos-rust': false });
    expect(decide(['Cargo.lock'])).toMatchObject({ audit: true, 'macos-rust': true });
    expect(decide(['packages/tmuxy-core/src/lib.rs'])).toMatchObject({ 'macos-rust': false });
    expect(decide(['packages/tmuxy-core/src/control_mode/connection/spawn.rs'])).toMatchObject({
      'macos-rust': true,
    });
  });

  // Not a list of files kept by hand: whichever has a macOS branch now.
  it('a file with a macOS branch triggers the macOS cargo test', () => {
    const macos = new Set(['packages/tmuxy-core/src/plugins.rs']);
    expect(decide(['packages/tmuxy-core/src/plugins.rs'], macos)).toMatchObject({
      'macos-rust': true,
      audit: false,
    });
    expect(decide(['packages/tmuxy-core/src/lib.rs'], macos)).toMatchObject({
      'macos-rust': false,
    });
    expect(macosBranches()).toContain('packages/tmuxy-core/src/host/prepare.rs');
  });

  it('this workflow and its actions run everything; another workflow runs nothing', () => {
    expect(decide(['.github/workflows/lint-and-tests.yml'])).toEqual(EVERYTHING);
    expect(decide(['.github/actions/install-webkit/action.yml'])).toMatchObject({
      desktop: true,
      v86: true,
    });
    expect(decide(['.github/workflows/nightly-perf.yml'])).toMatchObject({
      desktop: false,
      v86: false,
      audit: false,
    });
  });
});

describe("the workflows' own path filters", () => {
  const workflow = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../.github/workflows/lint-and-tests.yml'),
    'utf8',
  );

  it('reads a flow list and a block list, of the event and key asked for', () => {
    const text = [
      'on:',
      '  push:',
      "    paths-ignore: ['docs/**', '**/*.md'] # prose",
      '  pull_request:',
      '    paths:',
      '      - src/**',
      "      # the demo's",
      "      - '!docs/wiki/**'",
      '  workflow_dispatch:',
    ].join('\n');
    expect(workflowFilter(text, 'push', 'paths-ignore')).toEqual(['docs/**', '**/*.md']);
    expect(workflowFilter(text, 'push', 'paths')).toEqual([]);
    expect(workflowFilter(text, 'pull_request', 'paths')).toEqual(['src/**', '!docs/wiki/**']);
  });

  it('lint and tests ignores the same paths on a push and a pull request', () => {
    const ignored = workflowFilter(workflow, 'push', 'paths-ignore');
    expect(ignored.length).toBeGreaterThan(0);
    expect(workflowFilter(workflow, 'pull_request', 'paths-ignore')).toEqual(ignored);
  });

  it("matches a glob as GitHub does: '*' stays in a directory, '**/' may span none", () => {
    expect(globMatches('**/*.md', 'README.md')).toBe(true);
    expect(globMatches('**/*.md', 'a/b/c.md')).toBe(true);
    expect(globMatches('docs/**', 'docs/a/b.png')).toBe(true);
    expect(globMatches('*.md', 'a/b.md')).toBe(false);
    expect(globMatches('**/*.md', 'a/bmd')).toBe(false);
  });
});

describe('the commit whose run tested a commit', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tested-commit-'));
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));
  // Not the checkout's own repository, whatever a git hook exported.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: repo,
      env,
      encoding: 'utf8',
    }).trim();
  const commit = (file) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.appendFileSync(path.join(repo, file), 'x\n');
    git('add', file);
    git('commit', '-q', '--no-gpg-sign', '-m', file);
    return git('rev-parse', 'HEAD');
  };

  it('is itself, or the nearest ancestor that changed more than ignored paths', () => {
    git('init', '-q');
    const first = commit('README.md');
    const code = commit('src/a.rs');
    commit('docs/x.png');
    const prose = commit('notes/y.md');
    const ignore = ['docs/**', '**/*.md'];
    expect(testedCommit(prose, { cwd: repo, ignore })).toBe(code);
    expect(testedCommit(code, { cwd: repo, ignore })).toBe(code);
    // Nothing before the first commit to fall back on.
    expect(testedCommit(first, { cwd: repo, ignore })).toBe(first);
  });
});
