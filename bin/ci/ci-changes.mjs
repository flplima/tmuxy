#!/usr/bin/env node
/**
 * Which of the gated CI jobs a push can skip, from the files it changed.
 *
 * The desktop job and the v86 probe are the two longest jobs of
 * lint-and-tests.yml. `audit` runs only when a lockfile moved: an advisory
 * against a dependency no push touched is a Dependabot alert. The [nightly]
 * E2E tier, which a push skips, runs on one more runner when the push edited
 * the suites it lives in.
 *
 * Two shapes of rule:
 *
 *   SKIPPABLE — the job runs unless EVERY changed file is irrelevant to it.
 *               The safe direction: a file no pattern names runs the job.
 *   TRIGGERED — the job runs only when SOME changed file is one it covers.
 *
 * A base the checkout cannot reach (a force-push, the first push of a branch,
 * a tag) runs everything: the filter only ever saves time, never coverage.
 *
 * This is also the one reader of the workflows' own path filters
 * (`workflowFilter`): the release's `wait-ci` asks it which commit's runs
 * speak for a commit `lint and tests` skipped, and no other script parses a
 * `paths-ignore` (bin/ci/homes.json).
 *
 * Usage: node bin/ci/ci-changes.mjs <base-sha>
 *   prints `name=true|false` lines for $GITHUB_OUTPUT, a summary on stderr.
 *        node bin/ci/ci-changes.mjs --tested-commit <sha>
 *   prints the commit whose `lint and tests` run tested <sha>'s code.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** What no gated job reads: prose, agent instructions, CI plumbing of its own. */
const PROSE = [/^docs\//, /\.md$/, /^\.agents\//];
const TOOLING = [
  /^bin\/.*\.mjs$/,
  // The clips and the video: run by hand, shipped nowhere.
  /^marketing\//,
  /^(\.prettierignore|eslint\.config\.mjs|\.gitignore)$/,
  // Another workflow, or a dependabot/issue/PR template; this workflow and
  // the composite actions it calls are NOT here, since they shape the jobs.
  /^\.github\/(?!workflows\/lint-and-tests\.yml$|actions\/)/,
];

export const SKIPPABLE = {
  // The Tauri app links tmuxy-core and tmuxy-server (with tmuxy-verbs under
  // it) and bundles the UI, the CLI (packages/tmuxy-cli) and
  // the shipped tmux confs (packages/tmuxy-core/assets, include_str!'d by
  // tmuxy-core). Its suites are tests/tauri and tests/smoke, on tests/helpers.
  desktop: [
    ...PROSE,
    ...TOOLING,
    /^tests\/(?!tauri\/|smoke\/|helpers\/)/,
    /^packages\/tmuxy-(demo|wasm)\//,
    /^packages\/tmuxy-ui\/(src\/stories\/|scripts\/|\.storybook\/|eslint-rules\/)/,
  ],
  // The v86 probe runs Storybook over tmuxy-wasm (on tmuxy-core) and a guest
  // image baked from tmuxy-verbs, the CLI and the shipped confs.
  v86: [...PROSE, ...TOOLING, /^tests\//, /^packages\/tmuxy-(demo|server|tauri-app)\//],
};

export const TRIGGERED = {
  // `cargo test` on a Mac: the desktop app, the CLI its tests drive, the pty
  // spawn of `tmux -CC` (macOS's launchd reaps a server left with no client,
  // with no cfg to show it), and any other file with a macOS branch
  // (`macosBranches`).
  'macos-rust': [
    /^packages\/tmuxy-tauri-app\//,
    /^packages\/tmuxy-cli\//,
    /^packages\/tmuxy-core\/src\/control_mode\/connection(\.rs$|\/)/,
    /^Cargo\.(toml|lock)$/,
    /^\.github\/workflows\/lint-and-tests\.yml$/,
  ],
  audit: [
    /^package-lock\.json$/,
    /^Cargo\.lock$/,
    /^\.cargo\/audit\.toml$/,
    /^\.github\/workflows\/lint-and-tests\.yml$/,
  ],
  // The [nightly] E2E tier on one more runner (bin/ci/e2e-plan.mjs
  // --with-nightly): a push that edits the web suites or their helpers is
  // the one most likely to break a nightly test, and otherwise the next
  // night's run is the first to say so.
  'nightly-e2e': [
    /^tests\/(?!cli\/|tauri\/|perf\/)/,
    /^bin\/ci\/e2e-plan\.mjs$/,
    /^\.github\/workflows\/lint-and-tests\.yml$/,
  ],
};

const SELF = 'bin/ci/ci-changes.mjs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/** The Rust files with a `cfg(target_os = "macos")` branch, as the checkout has them. */
export function macosBranches() {
  try {
    return new Set(git('grep', '-l', '-F', 'target_os = "macos"', '--', '*.rs').split('\n'));
  } catch {
    return new Set();
  }
}

/**
 * The decision for each job: `true` to run it. `files` is the changed
 * paths, or null when they cannot be known — then everything runs, and so it
 * does when this file itself changed, since a rule is proven by the jobs it
 * would have skipped.
 */
export function decide(files, macos = macosBranches()) {
  const all = files === null || files.includes(SELF);
  const matches = (patterns, file) => patterns.some((p) => p.test(file));
  const out = {};
  for (const [job, irrelevant] of Object.entries(SKIPPABLE)) {
    out[job] = all || files.some((f) => !matches(irrelevant, f));
  }
  for (const [job, covered] of Object.entries(TRIGGERED)) {
    out[job] = all || files.some((f) => matches(covered, f));
  }
  out['macos-rust'] ||= files.some((f) => macos.has(f));
  return out;
}

/**
 * The globs of `on.<event>.<key>` (`paths` or `paths-ignore`) in a workflow's
 * text, written as a flow list or a block one; empty when it names none.
 */
export function workflowFilter(content, event, key) {
  const unquoted = (glob) => glob.trim().replace(/^(['"])(.*)\1$/, '$2');
  const lines = content.split('\n');
  let at = lines.findIndex((line) => line === `  ${event}:`);
  if (at === -1) return [];
  for (at += 1; at < lines.length && !/^ {0,2}\S/.test(lines[at]); at++) {
    const match = new RegExp(`^ {4}${key}:\\s*(.*)$`).exec(lines[at]);
    if (!match) continue;
    const flow = /^\[(.*)\]/.exec(match[1])?.[1];
    if (flow !== undefined) return flow.split(',').map(unquoted).filter(Boolean);
    const globs = [];
    for (const line of lines.slice(at + 1)) {
      const item = /^ {6}- (.+?)\s*$/.exec(line);
      if (item) globs.push(unquoted(item[1]));
      else if (!/^\s*#/.test(line)) break;
    }
    return globs;
  }
  return [];
}

/** A path filter's glob, as GitHub reads it: `*` stays in a directory, `**` does not. */
export function globMatches(glob, file) {
  const source = glob.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (token) => {
    if (token === '**/') return '(?:.*/)?';
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    if (token === '?') return '[^/]';
    return `\\${token}`;
  });
  return new RegExp(`^${source}$`).test(file);
}

const TESTS_WORKFLOW = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../.github/workflows/lint-and-tests.yml',
);

/**
 * The commit whose `lint and tests` run tested `sha`'s code: `sha` itself, or,
 * when its change is only paths a push of that workflow ignores (so it got no
 * run), the nearest first-parent ancestor that changed anything else.
 */
export function testedCommit(
  sha,
  {
    cwd,
    ignore = workflowFilter(fs.readFileSync(TESTS_WORKFLOW, 'utf8'), 'push', 'paths-ignore'),
  } = {},
) {
  const run = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  let at = run('rev-parse', '--verify', `${sha}^{commit}`);
  for (;;) {
    let parent;
    try {
      parent = run('rev-parse', '--verify', '--quiet', `${at}^`);
    } catch {
      return at;
    }
    const files = run('diff', '--name-only', '--no-renames', parent, at)
      .split('\n')
      .filter(Boolean);
    if (files.some((file) => !ignore.some((glob) => globMatches(glob, file)))) return at;
    at = parent;
  }
}

/** The changed files between `base` and HEAD, or null when `base` cannot be had. */
function changedSince(base) {
  if (!base || /^0+$/.test(base)) return null;
  try {
    git('cat-file', '-e', `${base}^{commit}`);
  } catch {
    // A shallow checkout: fetch just that commit. A sha GitHub no longer has
    // (force-pushed away) fails here, and that is the "run everything" case.
    try {
      git('fetch', '--quiet', '--depth=1', 'origin', base);
    } catch {
      return null;
    }
  }
  try {
    return git('diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

const main = process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href;

if (main && process.argv[2] === '--tested-commit') {
  console.log(testedCommit(process.argv[3]));
} else if (main) {
  const base = process.argv[2];
  const files = changedSince(base);
  const decision = decide(files);
  for (const [job, run] of Object.entries(decision)) console.log(`${job}=${run}`);
  console.error(
    files === null
      ? `base ${base || '(none)'} not reachable: every job runs`
      : `${files.length} changed file(s) since ${base.slice(0, 8)}: ${JSON.stringify(decision)}`,
  );
}
