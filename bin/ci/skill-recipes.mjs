import fs from 'node:fs';
import path from 'node:path';
import { resolveDocPath, tracked } from './doc-paths.mjs';
import { testTitles, titleMatches } from './test-titles.mjs';

/**
 * Every step of a skill's recipe says what holds it. In a table of an agent
 * skill (`.agents/skills/**.md`) whose last column is `Check`, each row's last
 * cell starts with one marker:
 *
 *   [memory only]
 *   [enforced by `file`]
 *   [enforced by `file › test title`]
 *
 * and an enforcer that is named exists: the file is in the repo (spelled as the
 * docs spell paths) and it declares that test (test-titles.mjs). A renamed
 * check or test turns this red, rather than leaving a recipe that says a step
 * is guarded when nothing guards it. The tmuxy-feature recipes must be there to
 * be read: losing their tables is an error too.
 */
const SKILL_DOC = /^\.agents\/skills\/.+\.md$/;
const RECIPES = '.agents/skills/tmuxy-feature/';
const MARKER = /^\[(?:memory only|enforced by `([^`]+)`)\]/;
const ANY_MARKER = /\[(?:memory only|enforced by\b)/g;

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** The body rows of every table of `text` whose last column is `Check`: `{line, cell}`. */
export function recipeRows(text) {
  const rows = [];
  let inTable = false;
  let checked = false;
  text.split('\n').forEach((line, index) => {
    if (!line.startsWith('|')) {
      inTable = false;
      return;
    }
    const cells = cellsOf(line);
    const last = cells[cells.length - 1];
    if (!inTable) {
      inTable = true;
      checked = last === 'Check';
      return;
    }
    if (checked && !/^:?-+:?$/.test(last)) rows.push({ line: index + 1, cell: last });
  });
  return rows;
}

/** What is wrong with a row's `Check` cell, or null. `find(file)` is the repo path or null. */
export function markerProblem(cell, find, titles) {
  const marker = cell.match(MARKER);
  if (!marker || cell.match(ANY_MARKER).length !== 1) {
    return 'must start with exactly one of [memory only] or [enforced by `check`]';
  }
  if (marker[1] === undefined) return null;
  const [named, ...rest] = marker[1].split('›');
  const file = find(named.trim());
  if (file === null) return `names an enforcer that does not exist: ${named.trim()}`;
  const title = rest.join('›').trim();
  if (title && !titles(file).some((declared) => titleMatches(title, declared))) {
    return `names a test ${file} does not declare: ${title}`;
  }
  return null;
}

export function checkSkillRecipes(root, addError, { worktree = false } = {}) {
  const files = tracked(root, worktree);
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const find = (named) => resolveDocPath(named, (candidate) => files.has(candidate));
  const titles = (file) => testTitles(file, read(file));
  let recipes = 0;
  for (const doc of [...files].filter((file) => SKILL_DOC.test(file))) {
    for (const { line, cell } of recipeRows(read(doc))) {
      if (doc.startsWith(RECIPES)) recipes++;
      const problem = markerProblem(cell, find, titles);
      if (problem) addError(`[skills] ${doc}:${line} the Check cell ${problem}`);
    }
  }
  if (recipes === 0) {
    addError(
      `[skills] ${RECIPES} has no recipe rows: a table of steps ends in a \`Check\` column.`,
    );
  }
}
