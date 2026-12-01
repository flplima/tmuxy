import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { TerminalLine } from './TerminalLine';
import type { CellLine } from '../../domain/wireCells';
import { CellGridDecorator } from '../../stories/cellGrid';
import { cellGridReady, cellWidthOf, textRange } from '../../stories/cellGridHelpers';

/**
 * A row per class of Unicode a terminal program prints, each glyph between two
 * `|` markers: its INK has to stay inside the cells tmux gave it, and the
 * markers on theirs. Ink is measured on a canvas in the font the glyph is
 * drawn in (a range over the text measures only its advance), so a glyph that
 * advances one cell and paints past it is caught too.
 */
const meta: Meta<typeof TerminalLine> = {
  title: 'Components/UnicodeSweep',
  component: TerminalLine,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <CellGridDecorator style={{ width: 640, padding: 12 }}>
        <pre className="terminal-content">
          <Story />
        </pre>
      </CellGridDecorator>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof TerminalLine>;

/** One cell's text and the columns tmux counts for it. */
type Glyph = readonly [text: string, cols: 1 | 2];

/**
 * How far past its cells ink may reach, in cells: glyphFit leaves a glyph up
 * to 1.15 cells wide alone, and box drawing overlaps its neighbour on purpose.
 */
const SLACK = 0.16;

/** As the backend sends it: one entry per tmux cell, a wide glyph then a blank. */
function buildRow(glyphs: readonly Glyph[]) {
  const line: CellLine = [{ c: '|' }];
  const placed = glyphs.map(([text, cols]) => {
    const cell = line.length;
    const offset = line.map((c) => c.c).join('').length;
    line.push({ c: text });
    if (cols === 2) line.push({ c: ' ' });
    const after = line.length;
    line.push({ c: '|' });
    return { text, cols, cell, offset, after };
  });
  return { line, placed };
}

/** Where the text at `offset` is painted, in px from the row's left edge. */
function inkOf(line: HTMLElement, offset: number, text: string): { left: number; right: number } {
  const range = textRange(line, offset, offset + text.length);
  const style = getComputedStyle(range.startContainer.parentElement!);
  const canvas = document.createElement('canvas').getContext('2d')!;
  canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const ink = canvas.measureText(text);
  const origin = range.getBoundingClientRect().left - line.getBoundingClientRect().left;
  return {
    left: origin - ink.actualBoundingBoxLeft,
    right: origin + ink.actualBoundingBoxRight,
  };
}

function sweep(glyphs: readonly Glyph[]): Story {
  const { line: cells, placed } = buildRow(glyphs);
  return {
    args: { line: cells },
    play: async ({ canvasElement }) => {
      await cellGridReady();
      const grid = canvasElement.querySelector('.terminal-container') as HTMLElement;
      const cellW = cellWidthOf(grid);
      const line = canvasElement.querySelector('.terminal-line') as HTMLElement;
      const style = getComputedStyle(grid.querySelector('.terminal-content')!);
      const font = `${style.fontSize} ${style.fontFamily}`;
      await Promise.all(glyphs.map(([text]) => document.fonts.load(font, text).catch(() => [])));
      await document.fonts.ready;

      // A face landing re-renders the row with the corrected fit.
      await waitFor(() => {
        const outside = placed.flatMap(({ text, cols, cell, offset, after }) => {
          const ink = inkOf(line, offset, text);
          const from = ink.left / cellW - cell;
          const to = ink.right / cellW - cell;
          const marker = textRange(
            line,
            offset + text.length + cols - 1,
            offset + text.length + cols,
          );
          const drift =
            (marker.getBoundingClientRect().left - line.getBoundingClientRect().left) / cellW -
            after;
          const inside = from >= -SLACK && to <= cols + SLACK && Math.abs(drift) < SLACK;
          const code = [...text].map((c) => c.codePointAt(0)!.toString(16)).join(' ');
          return inside ? [] : [{ code, cols, from, to, drift }];
        });
        expect(outside).toEqual([]);
      });
    },
  };
}

const wide = (...texts: string[]): Glyph[] => texts.map((t) => [t, 2]);
const narrow = (...texts: string[]): Glyph[] => texts.map((t) => [t, 1]);

export const Cjk: Story = sweep(wide('你', '語', 'あ', 'カ', '한', '！', '「'));

/** A text-style symbol made emoji by VS16: two columns to tmux. */
export const EmojiWithVs16: Story = sweep(wide('☁️', '❤️', '⚠️', '☑️', '\u{1f600}', '✅'));

export const BoxDrawing: Story = sweep(narrow(...'─│┌┐└┘├┤┬┴┼━┃╭╮╯╰═║╔╝█▀▄▌▐░▒▓'));

/** Nerd Font icons, in the private-use area. */
export const NerdFontIcons: Story = sweep(narrow('', '', '', '', '', '', '', '\u{f0318}'));

export const CombiningMarks: Story = sweep(narrow('é', 'å', 'ñ', 'ố', 'ü', 'q̣̇'));
