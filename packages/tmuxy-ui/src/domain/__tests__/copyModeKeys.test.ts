import { describe, it, expect } from 'vitest';
import type { CopyModeState } from '../copyMode';
import { handleCopyModeKey } from '../copyModeKeys';
import { selectWordAt } from '../../machines/app/actions/copyMode/scrollback';
import type { CellLine } from '../wireCells';
import { cellLine } from '../../test/model';
import { wireRow } from '../../test/cellRows';

/** One cell per argument; a wide character's second column is a cell of one space. */
const row = (...cells: string[]): CellLine => cells.map((c) => ({ c }));

function stateOf(
  rows: Array<string | CellLine>,
  extra: Partial<CopyModeState> = {},
): CopyModeState {
  const lines = rows.map((r) => (typeof r === 'string' ? cellLine(r) : r));
  return {
    mode: 'copy',
    lines: new Map(lines.map((line, i) => [i, line])),
    totalLines: lines.length,
    historySize: 0,
    loadedRanges: [[0, lines.length - 1]],
    loading: false,
    width: 40,
    height: 3,
    cursorRow: 0,
    cursorCol: 0,
    selectionMode: null,
    selectionAnchor: null,
    scrollTop: 0,
    ...extra,
  };
}

const press = (key: string, state: CopyModeState) => {
  const { state: next } = handleCopyModeKey(key, false, false, state);
  return [next.cursorRow, next.cursorCol];
};

describe('copy mode motions count columns, not UTF-16 units', () => {
  // `echo '😀abc def'`: the emoji covers columns 0-1, abc is at 2-4, def at 6-8.
  const emojiRow = row('😀', ' ', 'a', 'b', 'c', ' ', 'd', 'e', 'f');

  it('$ lands on the last character of a row that holds an emoji', () => {
    expect(press('$', stateOf([emojiRow]))).toEqual([0, 8]);
  });

  it('w, e and b stop on the words after an emoji', () => {
    expect(press('w', stateOf([emojiRow], { cursorCol: 2 }))).toEqual([0, 6]);
    expect(press('e', stateOf([emojiRow], { cursorCol: 2 }))).toEqual([0, 4]);
    expect(press('b', stateOf([emojiRow], { cursorCol: 6 }))).toEqual([0, 2]);
  });

  it('a word after a combining mark is where it shows', () => {
    // `printf 'é abc'`: the accented e is one cell at column 0.
    expect(press('w', stateOf([row('é', ' ', 'a', 'b', 'c')]))).toEqual([0, 2]);
  });

  it('moves over a plain ASCII row as before', () => {
    expect(press('$', stateOf(['abc def']))).toEqual([0, 6]);
    expect(press('w', stateOf(['abc def']))).toEqual([0, 4]);
    expect(press('e', stateOf(['abc def']))).toEqual([0, 2]);
    expect(press('b', stateOf(['abc def'], { cursorCol: 4 }))).toEqual([0, 0]);
  });
});

describe('a double click selects the word under the pointer', () => {
  const selected = (line: string | CellLine, col: number) => {
    const word = selectWordAt(stateOf([line]), 0, col, false);
    return [word?.selectionAnchor?.col, word?.cursorCol];
  };

  it('finds the word after an emoji in the columns it shows in', () => {
    expect(selected(row('😀', ' ', 'a', 'b', 'c', ' ', 'd'), 3)).toEqual([2, 4]);
  });

  it('selects a plain ASCII word as before', () => {
    expect(selected('xy abc d', 4)).toEqual([3, 5]);
  });
});

describe('a word is letters and digits of any script', () => {
  const selected = (line: string, col: number) => {
    const word = selectWordAt(stateOf([line]), 0, col, false);
    return [word?.selectionAnchor?.col, word?.cursorCol];
  };

  it('a double click on a word with an accent selects all of it', () => {
    expect(selected('open café now', 6)).toEqual([5, 8]);
  });

  it('a double click on a Cyrillic word selects it', () => {
    expect(selected('скажи привет миру', 8)).toEqual([6, 11]);
  });

  it('w, e and b move over the words of a Cyrillic line', () => {
    expect(press('w', stateOf(['привет мир', 'next']))).toEqual([0, 7]);
    expect(press('e', stateOf(['привет мир', 'next']))).toEqual([0, 5]);
    expect(press('b', stateOf(['привет мир'], { cursorCol: 9 }))).toEqual([0, 7]);
  });

  it('ASCII words and the punctuation between them are as before', () => {
    expect(selected('foo_bar1.baz', 2)).toEqual([0, 7]);
    expect(press('w', stateOf(['foo_bar1.baz']))).toEqual([0, 9]);
  });
});

describe('gg goes to the top; a lone g ends with its copy mode', () => {
  const rows = ['one', 'two', 'three', 'four'];
  /** Presses keys one after another, each landing on the state the last one left. */
  const typeKeys = (state: CopyModeState, ...keys: string[]) =>
    keys.reduce((s, key) => ({ ...s, ...handleCopyModeKey(key, false, false, s).state }), state);

  it('g then g goes to the first row', () => {
    const top = typeKeys(stateOf(rows, { cursorRow: 3, cursorCol: 2 }), 'g', 'g');
    expect([top.cursorRow, top.cursorCol]).toEqual([0, 0]);
  });

  it('a key between the two g is not gg', () => {
    const moved = typeKeys(stateOf(rows, { cursorRow: 3 }), 'g', 'k', 'g');
    expect(moved.cursorRow).toBe(2);
  });

  it('one g, copy mode left by the mouse, then one g in a new copy mode does not jump', () => {
    typeKeys(stateOf(rows, { cursorRow: 3 }), 'k', 'g');
    const again = typeKeys(stateOf(rows, { cursorRow: 3 }), 'g');
    expect(again.cursorRow).toBe(3);
  });
});

describe('PageUp and PageDown page like Ctrl+b and Ctrl+f', () => {
  // A pane 14 rows high over 302 rows, the cursor on the last.
  const paged = (key: string, ctrl: boolean, cursorRow: number, scrollTop: number) =>
    handleCopyModeKey(
      key,
      ctrl,
      false,
      stateOf([], { totalLines: 302, height: 14, cursorRow, scrollTop }),
    ).state.cursorRow;

  it('Ctrl+b and Ctrl+f move a page, as before', () => {
    expect(paged('b', true, 301, 288)).toBe(287);
    expect(paged('f', true, 100, 100)).toBe(114);
  });

  it('PageUp moves a page up and PageDown a page down', () => {
    expect(paged('PageUp', false, 301, 288)).toBe(287);
    expect(paged('PageDown', false, 100, 100)).toBe(114);
  });
});

describe('a wide character is one letter of its word, both its columns', () => {
  // `日本語abc` as the server sends it: 日 at 0-1, 本 at 2-3, 語 at 4-5, abc at 6-8.
  const cjk = () => stateOf([wireRow('cjk'), 'next']);

  it('a double click on a CJK word selects all of it', () => {
    const word = selectWordAt(cjk(), 0, 2, false);
    expect([word?.selectionAnchor?.col, word?.cursorCol]).toEqual([0, 8]);
  });

  it('e goes to the end of the word and w past it', () => {
    expect(press('e', cjk())).toEqual([0, 8]);
    expect(press('w', cjk())).toEqual([1, 0]);
  });
});
