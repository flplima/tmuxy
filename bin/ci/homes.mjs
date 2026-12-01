import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Each fact and each dangerous call has a home: the files that may write it
 * (bin/ci/homes.json). A fact the core generates for the UI and the CLI —
 * an option name, a state word, a window type — written out by hand
 * elsewhere is a copy that will drift, which is the tangle PR #177 undid; a
 * process started or tmux run from any file is a seam nobody reviewed.
 *
 * A rule names what it looks for (`literals`, or a `regex`), where (`scope`,
 * path prefixes; `ext`), and `allow`: the files that may, today's when the
 * rule came in. A new file that writes it fails; a file moved home is dropped
 * from the list, which only shrinks. Code lines only: comments, tests,
 * stories, fixtures and docs may say anything.
 *
 * An `allow` that is an object counts too: `{ file: n }` lets that file match
 * the rule's `regex` n times. One more fails, and so does one fewer until the
 * number is lowered: a ratchet inside the home.
 *
 * `node bin/ci/homes.mjs --baseline` prints, per rule, the files that match
 * now: what `allow` is set to when a rule is added.
 */

const EXEMPT = [
  /(^|\/)tests?\//,
  /(^|\/)__tests__\//,
  /\.test\.[cm]?[jt]sx?$/,
  /(^|\/|_)tests?(_[a-z0-9_]+)?\.rs$/,
  /\.stories\.tsx?$/,
  /\/stories\//,
  /\/fixtures\//,
  /\.md$/,
];

/** Lines that are code: comment lines dropped, by the file's language. */
export function codeLines(file, text) {
  const shell = !/\.[a-z]+$/.test(file) || file.endsWith('.sh');
  const comment = shell ? /^\s*#/ : /^\s*(\/\/|\/\*|\*)/;
  return text.split('\n').filter((line) => !comment.test(line));
}

/** Whether `file` (repo-relative) is in `rule`'s scope at all. */
export function inScope(rule, file) {
  if (EXEMPT.some((re) => re.test(file))) return false;
  if (!rule.scope.some((prefix) => file.startsWith(prefix))) return false;
  if (rule.ext && !rule.ext.some((ext) => file.endsWith(ext))) return false;
  return true;
}

/**
 * How often the code lines of `text` write what `rule` looks for: matches of
 * its `regex`, which may span lines, or lines holding one of its `literals`.
 */
export function countWrites(rule, file, text) {
  const lines = codeLines(file, text);
  if (rule.regex) return [...lines.join('\n').matchAll(new RegExp(rule.regex, 'gm'))].length;
  return lines.filter((line) => rule.literals.some((literal) => line.includes(literal))).length;
}

/** Whether the code lines of `text` write what `rule` looks for. */
export function writes(rule, file, text) {
  return countWrites(rule, file, text) > 0;
}

/** The files in scope that write it, and how often, for every rule. */
export function scan(rules, files, read) {
  return rules.map((rule) => {
    const counts = new Map();
    for (const file of files) {
      if (!inScope(rule, file)) continue;
      const count = countWrites(rule, file, read(file));
      if (count > 0) counts.set(file, count);
    }
    return { rule, found: [...counts.keys()], counts };
  });
}

/** Where a counted allowance and what its file writes now disagree. */
function countVerdicts({ rule, found, counts }) {
  if (Array.isArray(rule.allow)) return [];
  return found
    .filter((file) => Object.hasOwn(rule.allow, file) && counts.get(file) !== rule.allow[file])
    .map((file) => {
      const [now, allowed] = [counts.get(file), rule.allow[file]];
      const todo =
        now > allowed
          ? `Use the home it has (${rule.home}); the count only goes down.`
          : `Lower the number in bin/ci/homes.json to ${now}.`;
      return `[homes] ${file} writes ${rule.id} ${now} times, and bin/ci/homes.json allows ${allowed} (${rule.why}). ${todo}`;
    });
}

/** What `scan` found that its rule does not allow, and allowances gone stale. */
export function verdicts(scanned) {
  const errors = [];
  for (const entry of scanned) {
    const { rule, found } = entry;
    const allowed = Array.isArray(rule.allow) ? rule.allow : Object.keys(rule.allow);
    errors.push(...countVerdicts(entry));
    for (const file of found) {
      if (!allowed.includes(file)) {
        errors.push(
          `[homes] ${file} writes ${rule.id} (${rule.why}). Use the home it has (${rule.home}), or, if this file is a new home, add it to bin/ci/homes.json.`,
        );
      }
    }
    for (const file of allowed) {
      if (!found.includes(file)) {
        errors.push(
          `[homes] bin/ci/homes.json allows ${file} to write ${rule.id}, and it no longer does: drop it from the list.`,
        );
      }
    }
  }
  return errors;
}

function trackedFiles(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
}

/** The policy check (bin/ci/policy.mjs). */
export function checkHomes(root, addError) {
  const { rules } = JSON.parse(fs.readFileSync(path.join(root, 'bin/ci/homes.json'), 'utf8'));
  const read = (file) => {
    try {
      return fs.readFileSync(path.join(root, file), 'utf8');
    } catch {
      return '';
    }
  };
  for (const error of verdicts(scan(rules, trackedFiles(root), read))) addError(error);
}

if (process.argv[1] === new URL(import.meta.url).pathname && process.argv.includes('--baseline')) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const { rules } = JSON.parse(fs.readFileSync(path.join(root, 'bin/ci/homes.json'), 'utf8'));
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  for (const { rule, found, counts } of scan(rules, trackedFiles(root), read)) {
    const now = Array.isArray(rule.allow) ? found : Object.fromEntries(counts);
    console.log(`${rule.id}: ${JSON.stringify(now)}`);
  }
}
