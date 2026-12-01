import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { testTitles, titleMatches } from './test-titles.mjs';

/**
 * Every `file › title` in an `Enforced by` cell of docs/INVARIANTS*.md (and of
 * the capability catalog, docs/FEATURES*.md) names a
 * test that exists: a tracked file whose path ends in `file` declares a test
 * titled `title` (test-titles.mjs says what a title is). A `…` in a cited title
 * stands for any text, and a cell's `› title` with no file reuses the file named
 * before it. A test that moves to another file, or is renamed, without its row
 * following is an error here, rather than a row that claims an enforcer nothing
 * runs. A file cited with no title must be tracked.
 *
 * What is weaker than that is counted, and the counts may only go down
 * (bin/ci/ratchets.json, `enforcers`): rows with a `—` (something no test
 * holds), and catalog rows that name test files but no test.
 */
const SOURCE = /\.(?:rs|ts|tsx|js|mjs|sh)$/;
const ROW = /^\|\s*[A-Z]+\d+\s*\|/;
const DOC = /^docs\/(INVARIANTS|FEATURES).*\.md$/;
const TICKED = /`([^`]+)`/g;

const COUNTS = {
  invariantsUncovered: 'invariant rows whose Enforced-by cell has a `—` (nothing holds it)',
  featuresUncovered: 'feature rows whose Enforced-by cell has a `—`',
  featuresFileOnly: 'feature rows that name test files but no test (`file › title`)',
};

export function trackedFiles(root) {
  return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
}

/** The table rows of `text` that carry an id: `{id, line, cell}`, `cell` the last one. */
export function enforcedRows(text) {
  return text.split('\n').flatMap((line, index) => {
    if (!ROW.test(line)) return [];
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/);
    return [{ id: cells[0].trim(), line: index + 1, cell: cells[cells.length - 1].trim() }];
  });
}

/** Each cited test of a cell: `{file, title}`, `title` null for a bare file. */
export function citations(cell) {
  let file = null;
  const out = [];
  for (const [, reference] of cell.matchAll(TICKED)) {
    const [named, ...rest] = reference.split('›');
    if (rest.length === 0) {
      if (!SOURCE.test(named) || /\s/.test(named.trim())) continue;
      file = named.trim();
      out.push({ file, title: null });
      continue;
    }
    if (named.trim()) file = named.trim();
    const title = rest.join('›').trim();
    if (file && title) out.push({ file, title });
  }
  return out;
}

/** The errors of every citation, and the counts the ratchets hold. */
export function measure(root) {
  const tracked = trackedFiles(root);
  const sources = tracked.filter((file) => SOURCE.test(file));
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const declared = new Map();
  const titles = (file) => {
    if (!declared.has(file)) declared.set(file, testTitles(file, read(file)));
    return declared.get(file);
  };

  const errors = [];
  const counts = { invariantsUncovered: 0, featuresUncovered: 0, featuresFileOnly: 0 };
  for (const doc of tracked.filter((file) => DOC.test(file))) {
    const invariants = DOC.exec(doc)[1] === 'INVARIANTS';
    for (const { id, line, cell } of enforcedRows(read(doc))) {
      if (cell.includes('—')) counts[invariants ? 'invariantsUncovered' : 'featuresUncovered']++;
      const cited = citations(cell);
      if (!invariants && cited.length && cited.every((c) => c.title === null)) {
        counts.featuresFileOnly++;
      }
      for (const { file, title } of cited) {
        const candidates = sources.filter((f) => f === file || f.endsWith(`/${file}`));
        if (candidates.length && title === null) continue;
        if (candidates.some((f) => titles(f).some((t) => titleMatches(title, t)))) continue;
        const where = candidates.length
          ? `is no test in ${candidates.join(', ')}`
          : 'names no tracked file';
        const reference = title === null ? file : `${file} › ${title}`;
        errors.push(
          `[invariants] ${doc}:${line} ${id}: \`${reference}\` ${where}. ` +
            "Point the row's Enforced-by cell at the file and title the test has now.",
        );
      }
    }
  }
  return { errors, counts };
}

export function checkInvariantEnforcers(root, addError) {
  const { errors, counts } = measure(root);
  errors.forEach(addError);
  const ratchets = JSON.parse(fs.readFileSync(path.join(root, 'bin/ci/ratchets.json'), 'utf8'));
  for (const [kind, count] of Object.entries(counts)) {
    const limit = ratchets.enforcers[kind];
    if (count > limit) {
      addError(
        `[invariants] ${count} ${COUNTS[kind]}, over the ${limit} allowed (bin/ci/ratchets.json): cite the test that holds the new row.`,
      );
    } else if (count < limit) {
      addError(
        `[invariants] ${COUNTS[kind]} are down to ${count} from ${limit}: lower enforcers.${kind} in bin/ci/ratchets.json (node bin/ci/invariant-enforcers.mjs --update), so it stays down.`,
      );
    }
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const { counts } = measure(root);
  if (process.argv.includes('--update')) {
    const file = path.join(root, 'bin/ci/ratchets.json');
    const ratchets = JSON.parse(fs.readFileSync(file, 'utf8'));
    ratchets.enforcers = counts;
    fs.writeFileSync(file, `${JSON.stringify(ratchets, null, 2)}\n`);
  }
  console.log(JSON.stringify(counts));
}
