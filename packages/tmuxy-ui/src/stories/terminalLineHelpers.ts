import type { CellLine } from '../domain/wireCells';

export function text(str: string): CellLine {
  return str.split('').map((c) => ({ c }));
}

export function styled(str: string, style: Record<string, unknown>): CellLine {
  return str.split('').map((c) => ({ c, s: style }));
}

/**
 * A wide character as the backend emits it: the character in one cell plus a
 * blank continuation cell, so the line's cell count already covers both
 * columns. `c` may be several code units (emoji + VS16, ZWJ sequences).
 */
export function wide(c: string): CellLine {
  return [{ c }, { c: ' ' }];
}

/** Boxes are pinned to whole cells; allow 0.05px of rounding. */
export const CELL_TOLERANCE = 0.05;

export function spanWithText(canvasElement: HTMLElement, needle: string): HTMLElement {
  const spans = Array.from(canvasElement.querySelectorAll<HTMLElement>('.terminal-line > span'));
  const el = spans.find((s) => s.textContent === needle);
  if (!el) throw new Error(`no span with text ${JSON.stringify(needle)}`);
  return el;
}

export function grid(canvasElement: HTMLElement): HTMLElement {
  return canvasElement.querySelector('.terminal-container') as HTMLElement;
}

/** A Nerd Font branch icon — private-use area, so no fallback font has it. */
export const ICON = '';

/** An editor's cursor line: every cell on the row carries its background. */
export const CURSOR_LINE = { bg: 237 };

/**
 * A canvas answers from the faces the document has already loaded and never
 * fetches one itself, so `glyphFit` and this probe can measure the fallback
 * font while the page is laid out in the real one, at different moments.
 * Waiting for the face this glyph needs keeps both on the same typeface.
 */
export async function measureGlyphNaturalInk(
  canvasElement: HTMLElement,
  glyph: string,
): Promise<number> {
  const paneStyle = getComputedStyle(grid(canvasElement).querySelector('.terminal-content')!);
  const font =
    paneStyle.font ||
    `${paneStyle.fontStyle} ${paneStyle.fontWeight} ${paneStyle.fontSize} ${paneStyle.fontFamily}`;

  await document.fonts.load(font, glyph);
  await document.fonts.ready;

  return paintedWidth(font, glyph, parseFloat(paneStyle.fontSize));
}

/**
 * How wide the glyph really paints: drawn on a canvas and read back, the
 * columns with any ink counted. Pixels rather than `actualBoundingBox*`, which
 * is what the app measures with: a check of its answer needs another source.
 */
function paintedWidth(font: string, glyph: string, size: number): number {
  const w = Math.ceil(size * 4);
  const h = Math.ceil(size * 3);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = font;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(glyph, Math.round(size), Math.round(size * 2));
  const { data } = ctx.getImageData(0, 0, w, h);
  let first = w;
  let last = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! > 32) {
        if (x < first) first = x;
        if (x > last) last = x;
      }
    }
  }
  return last < first ? 0 : last - first + 1;
}
