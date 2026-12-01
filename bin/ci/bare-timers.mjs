import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A bare timer under machines/ or infra/ is a continuation nothing ties to
 * its owner: it can land after the actor stopped, the connection changed or a
 * newer request replaced it. `scheduleOnce` and `Generation`
 * (packages/tmuxy-ui/src/infra/generation.ts) tie it to one. The bare calls
 * left from before are counted (bin/ci/ratchets.json), and the count only
 * goes down.
 */

const SCOPE = ['packages/tmuxy-ui/src/machines/', 'packages/tmuxy-ui/src/infra/'];
// The tests, and the helpers' own home: their one timer is the tied one.
const EXEMPT = [
  /(^|\/)__tests__\//,
  /\.test\.tsx?$/,
  /^packages\/tmuxy-ui\/src\/infra\/generation\.ts$/,
];
const TIMER = /\b(setTimeout|setInterval)\s*\(/g;

/** How many bare timer calls `text` makes, comments aside. */
export function bareTimers(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return code.match(TIMER)?.length ?? 0;
}

/** Whether `file` (repo-relative) is counted. */
export function counted(file) {
  return (
    SCOPE.some((prefix) => file.startsWith(prefix)) &&
    /\.tsx?$/.test(file) &&
    !EXEMPT.some((re) => re.test(file))
  );
}

/** What is wrong with a count of `now` under a ratchet of `limit`. */
export function verdict(now, limit) {
  if (now > limit) {
    return `[bare-timers] ${now} bare setTimeout/setInterval calls under machines/ and infra/, over the ${limit} allowed (bin/ci/ratchets.json). Use scheduleOnce, or guard the continuation with Generation (packages/tmuxy-ui/src/infra/generation.ts). node bin/ci/bare-timers.mjs lists them.`;
  }
  if (now < limit) {
    return `[bare-timers] down to ${now} bare timer calls from ${limit}: lower bareTimers in bin/ci/ratchets.json to ${now}, so it stays down.`;
  }
  return null;
}

/** The count per file, over the tracked files and the new ones. */
export function measure(root) {
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SCOPE],
    { cwd: root, encoding: 'utf8' },
  );
  const files = {};
  for (const file of listed.split('\0').filter(counted)) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) continue;
    const count = bareTimers(fs.readFileSync(full, 'utf8'));
    if (count > 0) files[file] = count;
  }
  return files;
}

const total = (files) => Object.values(files).reduce((sum, n) => sum + n, 0);

/** The policy check (bin/ci/policy.mjs). */
export function checkBareTimers(root, addError) {
  const { bareTimers: limit } = JSON.parse(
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
