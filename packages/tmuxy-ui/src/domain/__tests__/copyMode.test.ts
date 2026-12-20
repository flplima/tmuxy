import { describe, it, expect } from 'vitest';
import {
  clampColToLine,
  extractSelectedText,
  firstUnloadedGap,
  isWrappedRow,
  type CopyModeState,
} from '../copyMode';
import type { CellLine } from '../wireCells';
import { cellLine } from '../../test/model';
import { wireRow, wireWrapRows, WRAP_ROWS_WIDTH } from '../../test/cellRows';

const WIDTH = 10;

function makeState(
  rows: Record<number, string | CellLine>,
  extra: Partial<CopyModeState> = {},
): CopyModeState {
  const lines = new Map<number, CellLine>();
  for (const [row, text] of Object.entries(rows)) {
    lines.set(Number(row), typeof text === 'string' ? cellLine(text) : text);
  }
  return {
    mode: 'copy',
    lines,
    totalLines: Object.keys(rows).length,
    historySize: 0,
    loadedRanges: [],
    loading: false,
    width: WIDTH,
    height: Object.keys(rows).length,
    cursorRow: 0,
    cursorCol: 0,
    selectionMode: null,
    selectionAnchor: null,
    scrollTop: 0,
    ...extra,
  };
}

describe('isWrappedRow', () => {
  it('is true when the row fills the full width', () => {
    expect(isWrappedRow(cellLine('0123456789'), WIDTH)).toBe(true);
  });

  it('is false when the row is shorter than the width', () => {
    expect(isWrappedRow(cellLine('abc'), WIDTH)).toBe(false);
  });

  it('is false for an unloaded (undefined) row', () => {
    expect(isWrappedRow(undefined, WIDTH)).toBe(false);
  });

  it('is false when width is 0 (transiently empty/parked pane)', () => {
    expect(isWrappedRow([], 0)).toBe(false);
  });

  it('takes the mark the server put on a full row over its length', () => {
    // `wrap_rows.json`: a rule as wide as the pane, then a path that ran on.
    const [rule, , path] = wireWrapRows();
    expect(isWrappedRow(rule, WRAP_ROWS_WIDTH)).toBe(false);
    expect(isWrappedRow(path, WRAP_ROWS_WIDTH)).toBe(true);
  });
});

describe('extractSelectedText', () => {
  it('returns empty string when there is no selection', () => {
    expect(extractSelectedText(makeState({ 0: 'hello' }))).toBe('');
  });

  it('joins a wrapped logical line into one line (line mode)', () => {
    // "0123456789abc" wrapped at width 10 across rows 0 and 1
    const state = makeState(
      { 0: '0123456789', 1: 'abc' },
      {
        selectionMode: 'line',
        selectionAnchor: { row: 0, col: 0 },
        cursorRow: 1,
        cursorCol: WIDTH - 1,
      },
    );
    expect(extractSelectedText(state)).toBe('0123456789abc');
  });

  it('keeps a newline between separate (non-wrapped) logical lines', () => {
    const state = makeState(
      { 0: 'hello', 1: 'world' },
      {
        selectionMode: 'line',
        selectionAnchor: { row: 0, col: 0 },
        cursorRow: 1,
        cursorCol: WIDTH - 1,
      },
    );
    expect(extractSelectedText(state)).toBe('hello\nworld');
  });

  it('joins across a wrap boundary in char mode', () => {
    const state = makeState(
      { 0: '0123456789', 1: 'abc' },
      {
        selectionMode: 'char',
        selectionAnchor: { row: 0, col: 2 },
        cursorRow: 1,
        cursorCol: 1,
      },
    );
    expect(extractSelectedText(state)).toBe('23456789ab');
  });

  it('keeps the break after a full row the server says ended its line', () => {
    // A rule drawn to the edge, NEXT_LINE, a path that ran on, `$`.
    const rows = wireWrapRows();
    const state = makeState(Object.fromEntries(rows.map((row, i) => [i, row])), {
      width: WRAP_ROWS_WIDTH,
      selectionMode: 'line',
      selectionAnchor: { row: 0, col: 0 },
      cursorRow: rows.length - 1,
    });
    expect(extractSelectedText(state)).toBe(
      '====================\nNEXT_LINE\n/srv/data/archive/2024/q3-report.csv\n$',
    );
  });

  it('mixes wrapped joins and hard line breaks in one selection', () => {
    // rows 0+1 are one wrapped logical line; row 2 is a separate line
    const state = makeState(
      { 0: '0123456789', 1: 'tail', 2: 'next' },
      {
        selectionMode: 'line',
        selectionAnchor: { row: 0, col: 0 },
        cursorRow: 2,
        cursorCol: WIDTH - 1,
      },
    );
    expect(extractSelectedText(state)).toBe('0123456789tail\nnext');
  });
});

describe('extractSelectedText over cells of more than one UTF-16 unit', () => {
  /** One cell per argument; a wide character's second column is a cell of one space. */
  const row = (...cells: string[]): CellLine => cells.map((c) => ({ c }));
  const selecting = (line: CellLine, from: number, to: number) =>
    makeState(
      { 0: line },
      { selectionMode: 'char', selectionAnchor: { row: 0, col: from }, cursorCol: to },
    );

  it('copies the columns selected after an emoji', () => {
    // `echo 😀abc`: the emoji covers columns 0-1, abc is at 2-4.
    expect(extractSelectedText(selecting(row('😀', ' ', 'a', 'b', 'c'), 2, 4))).toBe('abc');
  });

  it('copies the columns selected after a combining mark', () => {
    // `printf 'e\u0301abc'`: the accented e is one cell at column 0.
    expect(extractSelectedText(selecting(row('e\u0301', 'a', 'b', 'c'), 1, 3))).toBe('abc');
  });

  it('copies the columns selected on a plain ASCII row', () => {
    expect(extractSelectedText(selecting(cellLine('xyabc'), 2, 4))).toBe('abc');
  });

  it('copies wide characters as they were printed, with no space after each', () => {
    // `日本語abc`: each character covers two columns, abc is at 6-8.
    const line = (row: CellLine) =>
      makeState({ 0: row }, { selectionMode: 'line', selectionAnchor: { row: 0, col: 0 } });
    expect(extractSelectedText(line(wireRow('cjk')))).toBe('日本語abc');
    expect(extractSelectedText(line(wireRow('emoji')))).toBe('\u2705 done');
    expect(extractSelectedText(selecting(wireRow('cjk'), 2, 7))).toBe('本語ab');
  });

  it('a click past the text puts the cursor on the last character', () => {
    expect(clampColToLine(makeState({ 0: row('😀', ' ', 'a', 'b', 'c') }), 0, 9)).toBe(4);
    expect(clampColToLine(makeState({ 0: 'xyabc' }), 0, 9)).toBe(4);
  });
});

describe('firstUnloadedGap', () => {
  it('finds the hole lazy loading leaves in the middle', () => {
    // The shape a select-all hits: the tail loaded on entry, the top filled
    // after the real history size arrived, and nothing in between — which is
    // the middle of the copied text going missing.
    expect(
      firstUnloadedGap(
        [
          [0, 29],
          [196, 309],
        ],
        310,
      ),
    ).toEqual([30, 195]);
  });

  it('reports the rows above and below what is loaded', () => {
    expect(firstUnloadedGap([[100, 200]], 310)).toEqual([0, 99]);
    expect(firstUnloadedGap([[0, 200]], 310)).toEqual([201, 309]);
  });

  it('is null once every row is covered', () => {
    expect(firstUnloadedGap([[0, 309]], 310)).toBeNull();
    expect(
      firstUnloadedGap(
        [
          [0, 100],
          [101, 309],
        ],
        310,
      ),
    ).toBeNull();
    // Overlapping and out-of-order ranges still count as covered.
    expect(
      firstUnloadedGap(
        [
          [50, 309],
          [0, 80],
        ],
        310,
      ),
    ).toBeNull();
  });

  it('has nothing to fill in an empty scrollback', () => {
    expect(firstUnloadedGap([], 0)).toBeNull();
    expect(firstUnloadedGap([], 5)).toEqual([0, 4]);
  });
});
