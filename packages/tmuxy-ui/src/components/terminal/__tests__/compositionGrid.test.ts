import { describe, expect, it } from 'vitest';
import type { CellLine } from '../../../domain/wireCells';
import { pid } from '../../../test/wire';
import { compositionGrid } from '../compositionGrid';

/** One cell per character; a wide character takes its own cell plus the blank after it. */
const row = (text: string): CellLine => Array.from(text, (c) => ({ c }));
const shown = (lines: CellLine[]) => lines.map((line) => line.map((cell) => cell.c).join(''));
const typing = (text: string, offset = text.length) => ({ paneId: pid('%1'), text, offset });

describe('the IME composition drawn into the terminal grid', () => {
  it('appears underlined at the cursor, with the caret after it', () => {
    const lines = [row('$ ab'), row(''), row('')];
    const out = compositionGrid(lines, 4, 0, 10, typing('ni'));
    expect(shown(out.lines)).toEqual(['$ abni', '', '']);
    expect(out.lines[0].slice(4).map((cell) => cell.s)).toEqual([
      { underline: true },
      { underline: true },
    ]);
    expect(out.lines[0][0].s).toBeUndefined();
    expect({ x: out.x, y: out.y }).toEqual({ x: 6, y: 0 });
  });

  it('pushes the text after the cursor right, keeping its cells as they were', () => {
    const lines = [row('HEADTAIL')];
    const tail = lines[0].slice(4);
    const out = compositionGrid(lines, 4, 0, 20, typing('ni'));
    expect(shown(out.lines)).toEqual(['HEADniTAIL']);
    out.lines[0].slice(6).forEach((cell, i) => expect(cell).toBe(tail[i]));
    expect({ x: out.x, y: out.y }).toEqual({ x: 6, y: 0 });
  });

  it('puts the caret where the IME has it inside the composition', () => {
    const out = compositionGrid([row('HEAD')], 4, 0, 20, typing('nihao', 2));
    expect(shown(out.lines)).toEqual(['HEADnihao']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 6, y: 0 });
  });

  it('gives a wide character two cells', () => {
    const out = compositionGrid([row('$ ')], 2, 0, 10, typing('你好'));
    expect(shown(out.lines)).toEqual(['$ 你 好 ']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 6, y: 0 });
  });

  it('wraps onto the empty row below, leaving a footer where it was', () => {
    const lines = [row('TOP'), row('> '), row(''), row('FOOT')];
    const out = compositionGrid(lines, 2, 1, 5, typing('abcdef'));
    expect(shown(out.lines)).toEqual(['TOP', '> abc', 'def', 'FOOT']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 3, y: 2 });
  });

  it('scrolls the top off when the wrap has no empty row to take, keeping the caret on screen', () => {
    const lines = [row('TOP'), row('> '), row('FOOT')];
    const out = compositionGrid(lines, 2, 1, 5, typing('abcdef'));
    expect(shown(out.lines)).toEqual(['> abc', 'def', 'FOOT']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 3, y: 1 });
  });

  it('reflows the rest of a line tmux had already wrapped', () => {
    const lines = [row('ABCDE'), row('FG')];
    const out = compositionGrid(lines, 2, 0, 5, typing('x'));
    expect(shown(out.lines)).toEqual(['ABxCD', 'EFG']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 3, y: 0 });
  });

  it('moves a wide character after the cursor to the next row whole, never split', () => {
    const lines = [row('a好 '), row('')];
    const out = compositionGrid(lines, 1, 0, 4, typing('xy'));
    expect(shown(out.lines)).toEqual(['axy', '好 ']);
  });

  it('starts a new row at a line break in the composition', () => {
    const out = compositionGrid([row('$ '), row('')], 2, 0, 10, typing('a\nb'));
    expect(shown(out.lines)).toEqual(['$ a', 'b']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 1, y: 1 });
  });

  it('takes the caret to the next row when the composition fills the last column', () => {
    const out = compositionGrid([row('$ '), row('')], 2, 0, 4, typing('ab'));
    expect(shown(out.lines)).toEqual(['$ ab', '']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 0, y: 1 });
  });

  it('pads a cursor past the end of the row with blanks', () => {
    const out = compositionGrid([row('$')], 3, 0, 10, typing('a'));
    expect(shown(out.lines)).toEqual(['$  a']);
    expect({ x: out.x, y: out.y }).toEqual({ x: 4, y: 0 });
  });

  it('draws on a copy: the grid tmux sent is left unchanged', () => {
    const lines = [row('ABCDE'), row('FG'), row('')];
    const before = structuredClone(lines);
    compositionGrid(lines, 2, 0, 5, typing('xyz'));
    expect(lines).toEqual(before);
  });
});
