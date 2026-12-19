import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Early returns inside E2E test bodies gated on the tmux version report green
 * without running the test body. Existing sites are tracked in
 * `docs/TMUX-VERSION-BUGS.md` and pinned by `versionEarlyReturns` in
 * `bin/ci/ratchets.json` so no new silent version skip lands uncounted.
 */

const SCOPE = ['tests/'];
const VERSION_EARLY_RETURN =
  /\bif\s*\([^\n]*(?:tmuxOlderThan|tmuxKeepsPromptMarks|OldTmux)[^\n]*\)\s*return\s*;/g;

/** How many tmux-version early returns `text` makes, comments aside. */
export function versionEarlyReturns(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return code.match(VERSION_EARLY_RETURN)?.length ?? 0;
}

/** Whether `file` (repo-relative) is counted. */
export function counted(file) {
  return file.startsWith('tests/') && file.endsWith('.test.js');
}

/** What is wrong with a count of `now` under a ratchet of `limit`. */
export function verdict(now, limit) {
  if (now > limit) {
    return `[version-skips] ${now} tmux-version early returns under tests/, over the ${limit} allowed (bin/ci/ratchets.json). Test the older-tmux fallback or document the gap explicitly; node bin/ci/version-skips.mjs lists them.`;
  }
  if (now < limit) {
    return `[version-skips] down to ${now} tmux-version early returns from ${limit}: lower versionEarlyReturns in bin/ci/ratchets.json to ${now}, so it stays down.`;
  }
  return null;
}

/** The count per file, over tracked and untracked test files. */
export function measure(root) {
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SCOPE],
    { cwd: root, encoding: 'utf8' },
  );
  const files = {};
  for (const file of listed.split('\0').filter(counted).sort()) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) continue;
    const count = versionEarlyReturns(fs.readFileSync(full, 'utf8'));
    if (count > 0) files[file] = count;
  }
  return files;
}

const total = (files) => Object.values(files).reduce((sum, n) => sum + n, 0);

/** The policy check (bin/ci/policy.mjs). */
export function checkVersionSkips(root, addError) {
  const { versionEarlyReturns: limit } = JSON.parse(
    fs.readFileSync(path.join(root, 'bin/ci/ratchets.json'), 'utf8'),
  );
  const error = verdict(total(measure(root)), limit);
  if (error) addError(error);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const files = measure(root);
  console.log(JSON.stringify({ total: total(files), files }, null, 2));
}
