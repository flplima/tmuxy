import { describe, expect, it } from 'vitest';
import { Linter } from 'eslint';
import rule from './no-unsettled-expect.mjs';

/** The rule's findings for `code` in `tests/x.test.js`. */
function lint(code, options = {}) {
  const linter = new Linter({ configType: 'flat' });
  return linter.verify(
    `async () => { ${code} };`,
    {
      files: ['**/*.js'],
      plugins: { tmuxy: { rules: { 'no-unsettled-expect': rule } } },
      rules: { 'tmuxy/no-unsettled-expect': ['error', options] },
    },
    `${process.cwd()}/tests/x.test.js`,
  );
}

const ids = (code, options) => lint(code, options).map((m) => m.messageId);

describe('tmuxy/no-unsettled-expect', () => {
  it('refuses an assertion on one reading, however the reading is dug into', () => {
    for (const code of [
      'expect(await paneCount()).toBe(2);',
      'expect(await page.evaluate(() => 1)).toBe(1);',
      'expect((await paneIds()).length).toBe(2);',
      'expect((await boxOf())?.width).toBe(2);',
      'expect(!(await isShown())).toBe(true);',
      "expect((await screen()).split('x')).toHaveLength(2);",
    ]) {
      expect(ids(code), code).toEqual(['unsettled']);
    }
  });

  it('allows a call that waits, a held promise and a value already waited for', () => {
    for (const code of [
      'expect(await waitForRows()).toHaveLength(2);',
      'expect(await listener.waitForLines(2)).toEqual([]);',
      'expect(await settled(() => paneCount())).toBe(2);',
      'expect(await waitUntil(() => paneCount())).toBe(2);',
      'const count = await settled(read); expect(count).toBe(2);',
      'expect(await sending).toBe(2);',
      'await expect(run()).resolves.toBe(2);',
    ]) {
      expect(ids(code), code).toEqual([]);
    }
  });

  it('allows the helpers listed as returning a settled value', () => {
    const code = 'expect(await openedTab()).toBe(1);';
    expect(ids(code, { settled: ['openedTab'] })).toEqual([]);
    expect(ids(code, { settled: ['other'] })).toEqual(['unsettled']);
  });

  const two = 'expect(await a()).toBe(1); expect(await b()).toBe(1);';

  it("holds a file to its ceiling: at it quiet, over it every site, under it 'lower'", () => {
    expect(ids(two, { ceilings: { 'tests/x.test.js': 2 } })).toEqual([]);
    expect(ids(two, { ceilings: { 'tests/x.test.js': 1 } })).toEqual(['unsettled', 'unsettled']);
    expect(ids(two, { ceilings: { 'tests/x.test.js': 3 } })).toEqual(['lower']);
    expect(ids('', { ceilings: { 'tests/x.test.js': 1 } })).toEqual(['lower']);
    expect(ids(two, { ceilings: { 'tests/other.test.js': 2 } })).toHaveLength(2);
  });
});
