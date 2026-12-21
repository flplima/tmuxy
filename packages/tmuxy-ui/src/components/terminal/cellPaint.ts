import type { CSSProperties } from 'react';
import type { CellColor, CellLine, CellStyle } from '../../domain/wireCells';
import { cellColorToCss, isWideChar, sanitizeTerminalCell } from './terminalShared';
import { cellsToCss } from '../../infra/dom/cellMetrics';
import { TERMINAL_AUTOLINK, TERMINAL_HYPERLINK } from '../../infra/dom/terminalDom';
import { glyphFit, tilesInRuns } from './glyphFit';
import { isBlockGlyph, blockGlyphStyle } from './blockGlyphs';
import { detectUrls, type DetectedUrl } from './urlDetect';

/** Inclusive. */
export interface SelectionCols {
  startCol: number;
  endCol: number;
}

export interface CellRun {
  text: string;
  cells: number;
  style: CellStyle | undefined;
  selected: boolean;
  /** `osc`: an OSC 8 hyperlink rather than a URL detected in the text. */
  link: { url: string; osc: boolean; group?: string } | null;
  wide: boolean;
  blockCh: string | null;
  fit: number | null;
}

const UNDERLINE_STYLE_HASH = { double: 1024, curly: 2048, dotted: 3072, dashed: 4096 } as const;
const CELL_SIZE_HASH = { dwl: 32, 'dhl-top': 64, 'dhl-bottom': 96 } as const;

function hashColor(
  h: number,
  color: CellColor | undefined,
  idxOff: number,
  rgbOff: number,
): number {
  if (color === undefined) return h;
  if (typeof color === 'number') return (h ^ (color + idxOff)) * 0x01000193;
  h = (h ^ (color.r + rgbOff)) * 0x01000193;
  h = (h ^ (color.g + rgbOff + 256)) * 0x01000193;
  return (h ^ (color.b + rgbOff + 512)) * 0x01000193;
}

/** FNV-1a-style hash of a style (FNV offset basis and prime). */
function styleKey(s: CellStyle | undefined): number {
  if (!s) return 0;
  let h = 0x811c9dc5;
  h = hashColor(h, s.fg, 256, 65536);
  h = hashColor(h, s.bg, 512, 66304);
  h = hashColor(h, s.underline_color, 768, 67072);
  const flags =
    (s.bold ? 1 : 0) |
    (s.italic ? 2 : 0) |
    (s.underline ? 4 : 0) |
    (s.inverse ? 8 : 0) |
    (s.dim ? 16 : 0) |
    (s.strikethrough ? 128 : 0);
  if (flags !== 0) h = (h ^ flags) * 0x01000193;
  if (s.underline_style) h = (h ^ UNDERLINE_STYLE_HASH[s.underline_style]) * 0x01000193;
  if (s.size) h = (h ^ CELL_SIZE_HASH[s.size]) * 0x01000193;
  if (s.url) {
    for (let i = 0; i < s.url.length; i++) {
      h = (h ^ s.url.charCodeAt(i)) * 0x01000193;
    }
  }
  return h | 0;
}

/**
 * The row's auto-detected URLs, by cell: detectUrls reports UTF-16 offsets,
 * and a cell can hold several code units (variation selectors, combining marks).
 */
export function rowUrlIndex(
  line: CellLine,
  rowUrls?: DetectedUrl[],
): { urls: DetectedUrl[]; urlAt: (cell: number) => number } {
  const offsets = new Array<number>(line.length);
  let text = '';
  for (let i = 0; i < line.length; i++) {
    offsets[i] = text.length;
    text += sanitizeTerminalCell(line[i].c);
  }
  const urls = rowUrls ?? detectUrls(text);
  const urlAt = (cell: number): number => {
    const off = offsets[cell];
    for (let u = 0; u < urls.length; u++) {
      if (off >= urls[u].start && off < urls[u].end) return u;
    }
    return -1;
  };
  return { urls, urlAt };
}

export function cellRuns(
  line: CellLine,
  selection: SelectionCols | null | undefined,
  { urls, urlAt }: ReturnType<typeof rowUrlIndex>,
): CellRun[] {
  const runs: CellRun[] = [];
  let run:
    | (CellRun & { sk: number; urlIdx: number; tiles: boolean; continuation: boolean })
    | null = null;
  for (let i = 0; i < line.length; i++) {
    const cell = line[i];
    const sk = styleKey(cell.s);
    const selected = !!selection && i >= selection.startCol && i <= selection.endCol;
    // An OSC 8 link wins over detection.
    const urlIdx = cell.s?.url ? -1 : urlAt(i);
    const wide = isWideChar(cell.c);
    // A wide character's second column: a box of its own with no text, so
    // nothing is copied for it and the run after it keeps its own columns.
    const continuation = cell.c === '';
    const blockCh = isBlockGlyph(cell.c) ? cell.c : null;
    const fit = !wide && !blockCh ? glyphFit(cell.c) : null;
    if (
      run &&
      // A wide glyph owns a 1-cell box and overflows into its blank
      // continuation cell rather than shifting a grouped span.
      !wide &&
      !run.wide &&
      !continuation &&
      !run.continuation &&
      // Fitted glyphs each keep a box of their own, except ones that tile in
      // runs: those share one box and one scale, so a braille graph is a span
      // a row, not a span a cell.
      (fit === null ? run.fit === null : fit === run.fit && tilesInRuns(cell.c) && run.tiles) &&
      blockCh === run.blockCh &&
      sk === run.sk &&
      selected === run.selected &&
      urlIdx === run.urlIdx
    ) {
      run.text += sanitizeTerminalCell(cell.c);
      run.cells++;
      continue;
    }
    const osc = cell.s?.url;
    run = {
      text: sanitizeTerminalCell(cell.c),
      cells: 1,
      style: cell.s,
      selected,
      link: osc
        ? { url: osc, osc: true }
        : urlIdx >= 0
          ? { url: urls[urlIdx].url, osc: false, group: urls[urlIdx].group }
          : null,
      wide,
      continuation,
      blockCh,
      fit,
      tiles: fit !== null && tilesInRuns(cell.c),
      sk,
      urlIdx,
    };
    runs.push(run);
  }
  return runs;
}

/** Blank cells a selection covers past the row's cells (a line selection reaches the last column). */
export function selectionPad(line: CellLine, selection: SelectionCols | null | undefined): number {
  if (!selection || selection.endCol < line.length) return 0;
  return Math.max(0, selection.endCol - Math.max(selection.startCol, line.length) + 1);
}

function applyTextDecoration(css: CSSProperties, style: CellStyle, selected: boolean): void {
  const hasUnderline = Boolean(style.underline || style.underline_style);
  if (hasUnderline && style.strikethrough) {
    css.textDecorationLine = 'underline line-through';
  } else if (hasUnderline) {
    css.textDecorationLine = 'underline';
  } else if (style.strikethrough) {
    css.textDecorationLine = 'line-through';
  }
  if (style.underline_style) {
    css.textDecorationStyle = style.underline_style === 'curly' ? 'wavy' : style.underline_style;
  }
  if (!selected && hasUnderline && style.underline_color !== undefined) {
    css.textDecorationColor = cellColorToCss(style.underline_color);
  }
}

/** A selected cell keeps its weight, slant and decorations but takes the selection's colours. */
function cellCss(style: CellStyle, selected: boolean): CSSProperties {
  const css: CSSProperties = {};
  if (style.bold) css.fontWeight = 'bold';
  if (style.italic) css.fontStyle = 'italic';
  applyTextDecoration(css, style, selected);
  if (selected) return css;
  if (style.fg !== undefined) css.color = cellColorToCss(style.fg);
  if (style.bg !== undefined) css.backgroundColor = cellColorToCss(style.bg);
  if (style.inverse) {
    const fg = css.color;
    const bg = css.backgroundColor;
    css.color = bg || 'var(--term-background)';
    css.backgroundColor = fg || 'var(--term-foreground)';
  }
  if (style.dim) {
    // SGR 2 fades the displayed foreground, including after reverse video.
    css.color = `color-mix(in srgb, ${css.color ?? 'var(--term-foreground)'} 50%, transparent)`;
  }
  return css;
}

/** `links` false paints a link's text as plain text (a picture of a pane, not the pane). */
export function runPaint(
  run: CellRun,
  links = true,
): { className: string | undefined; style: CSSProperties } {
  let style: CSSProperties = run.style ? cellCss(run.style, run.selected) : {};
  const size = run.style?.size;
  // Pinned to whole cells whatever the glyphs: a glyph whose advance differs
  // from the cell (emoji, spinners, CJK) paints over its box instead of
  // pushing the rest of the line. A DEC / OSC 66 scaled run is twice as wide.
  style.width = cellsToCss(run.cells * (size ? 2 : 1));
  // Block Elements are CSS rectangles so stacked rows tile seamlessly (a
  // font's glyph does not fill the cell); the character stays as transparent
  // text for copy/paste.
  if (run.blockCh && !run.selected) {
    const painted = blockGlyphStyle(
      run.blockCh,
      (style.color as string) ?? 'var(--term-foreground)',
    );
    if (painted) style = { ...style, ...painted, color: 'transparent' };
  }
  const classes = [
    run.link && links ? (run.link.osc ? TERMINAL_HYPERLINK : TERMINAL_AUTOLINK) : undefined,
    run.selected ? 'terminal-selected' : undefined,
    run.fit !== null ? 'terminal-fit' : undefined,
    // A wide glyph paints past its 1-cell box into the next cell; lifting
    // it keeps that cell's background from painting over its right half.
    run.wide ? 'terminal-wide' : undefined,
    size ? 'terminal-scaled' : undefined,
  ].filter(Boolean);
  return { className: classes.join(' ') || undefined, style };
}

/**
 * The background a row's edge takes (`RowEdges`), so a status line or an
 * editor gutter painted edge to edge reaches the pane border.
 */
export function rowEdgeBackground(style: CellStyle | undefined): string | undefined {
  if (!style) return undefined;
  const fg = style.fg !== undefined ? cellColorToCss(style.fg) : '';
  const bg = style.bg !== undefined ? cellColorToCss(style.bg) : '';
  const painted = style.inverse ? fg || 'var(--term-foreground)' : bg;
  return painted || undefined;
}
