import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkillRecipes, markerProblem, recipeRows } from './skill-recipes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const find = (file) => (file === 'tests/a.test.js' ? file : null);
const titles = () => ['a change to ${key} reaches the UI'];

describe('the rows of a recipe', () => {
  it('are the body rows of a table whose last column is Check', () => {
    const text = [
      '| # | Do | Check |',
      '| --- | --- | --- |',
      '| 1 | a `a \\| b` | [memory only] |',
      '',
      '| Kind | Update |',
      '| --- | --- |',
      '| x | y |',
    ].join('\n');
    expect(recipeRows(text)).toEqual([{ line: 3, cell: '[memory only]' }]);
  });
});

describe('a Check cell', () => {
  const problem = (cell) => markerProblem(cell, find, titles);

  it('passes with a marker, and a note after it', () => {
    for (const cell of [
      '[memory only]',
      '[memory only] review the diff',
      '[enforced by `tests/a.test.js`] types',
      '[enforced by `tests/a.test.js › a change to … reaches the UI`]',
    ]) {
      expect(problem(cell), cell).toBeNull();
    }
  });

  it('fails without exactly one marker up front', () => {
    for (const cell of [
      '',
      'CI',
      'see [memory only]',
      '[enforced by CI]',
      '[memory only] [enforced by `tests/a.test.js`]',
    ]) {
      expect(problem(cell), cell).toMatch(/exactly one/);
    }
  });

  it('fails when the enforcer or its test is gone', () => {
    expect(problem('[enforced by `tests/gone.test.js`]')).toMatch(/does not exist/);
    expect(problem('[enforced by `tests/a.test.js › another test`]')).toMatch(/does not declare/);
  });
});

describe('the repo’s skills', () => {
  it('mark every step with what holds it', () => {
    const errors = [];
    checkSkillRecipes(ROOT, (e) => errors.push(e), { worktree: true });
    expect(errors).toEqual([]);
  });
});
