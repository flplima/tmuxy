/**
 * A recorded row of cells as the runs the mock draws: neighbouring cells of
 * one style joined into a span, each with the colour and weight a terminal
 * gives it. The rule is the app's (`components/terminal/cellPaint.ts`),
 * restated in plain CSS values so the mock imports no app component: the 16
 * ANSI colours are the theme's `--term-*` tokens, a 256-colour or RGB cell is
 * its colour mixed toward the theme by `--term-extended-colors`.
 */

import type { CellColor, CellStyle, UnderlineStyle } from '../../domain/wireCells';

export interface MockRun {
  text: string;
  color?: string;
  background?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  underlineStyle?: UnderlineStyle;
  underlineColor?: string;
  strikethrough?: boolean;
}

const ANSI = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'bright-black',
  'bright-red',
  'bright-green',
  'bright-yellow',
  'bright-blue',
  'bright-magenta',
  'bright-cyan',
  'bright-white',
];

/** xterm's 256 colours past the first 16: a 6x6x6 cube, then 24 greys. */
function xterm256(index: number): [number, number, number] {
  if (index >= 232) {
    const grey = 8 + (index - 232) * 10;
    return [grey, grey, grey];
  }
  const i = index - 16;
  const level = (v: number) => (v === 0 ? 0 : 55 + v * 40);
  return [level(Math.floor(i / 36)), level(Math.floor((i % 36) / 6)), level(i % 6)];
}

export function cellColour(color: CellColor): string {
  if (typeof color === 'number' && color < 16) return `var(--term-${ANSI[color]})`;
  const [r, g, b] = typeof color === 'number' ? xterm256(color) : [color.r, color.g, color.b];
  const lightness = Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) / 2.55);
  return (
    `color-mix(in srgb, rgb(${r}, ${g}, ${b}) var(--term-extended-colors), ` +
    `color-mix(in srgb, var(--term-foreground) ${lightness}%, var(--term-background)))`
  );
}

/** A style's paint: reverse video swaps the two, faint halves the text. */
function paint(s: CellStyle): Omit<MockRun, 'text'> {
  let color = s.fg === undefined ? undefined : cellColour(s.fg);
  let background = s.bg === undefined ? undefined : cellColour(s.bg);
  if (s.inverse) {
    [color, background] = [
      background ?? 'var(--term-background)',
      color ?? 'var(--term-foreground)',
    ];
  }
  if (s.dim) color = `color-mix(in srgb, ${color ?? 'var(--term-foreground)'} 50%, transparent)`;
  const underlineColor =
    s.underline_color === undefined ? undefined : cellColour(s.underline_color);
  return {
    color,
    background,
    bold: s.bold,
    italic: s.italic,
    underline: s.underline,
    underlineStyle: s.underline_style,
    underlineColor,
    strikethrough: s.strikethrough,
  };
}

const sameStyle = (a: CellStyle | undefined, b: CellStyle | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A row's cells, joined into runs of one style; trailing blanks of no style dropped. */
export function rowRuns(row: readonly { c: string; s?: CellStyle }[]): MockRun[] {
  let end = row.length;
  while (end > 0 && row[end - 1].c === ' ' && !row[end - 1].s) end--;
  const runs: { text: string; s?: CellStyle }[] = [];
  for (const cell of row.slice(0, end)) {
    const last = runs[runs.length - 1];
    if (last && sameStyle(last.s, cell.s)) last.text += cell.c;
    else runs.push({ text: cell.c, s: cell.s });
  }
  return runs.map(({ text, s }) => ({ text, ...(s ? paint(s) : {}) }));
}
