/**
 * The phone layout: on a narrow window or a coarse pointer the app is the
 * desktop's tab strip, the whole 80 × 25 terminal under it, a key row under
 * that and, under a bar a finger drags, the bottom view (the menu, the tree,
 * the side pane), with no bottom bar of its own. Held sideways (landscape),
 * under the same strip, the terminal takes the middle of the screen at the
 * height that fits its 25 rows over the keys' one row, the tree on its left
 * and the side pane on its right.
 *
 * The pty is never sized to the phone. The client asks for the classic 80 × 24
 * window and shrinks the cell until 80 columns span the screen, a few pixels
 * of padding each side and the room a theme's inner pane padding takes
 * (sizeActor's `SET_GRID_ROOM`), keeping the terminal's row ratio so a pinch zoom
 * reads true. The status line under it and the rest of the chrome keep their
 * own size.
 *
 * What a finger does on the terminal is components/terminal/usePaneTouch.ts;
 * the key row, the zoom, the bar and the bottom view are App.tsx and the
 * `phone` state slice (domain/phoneSplit.ts).
 */

import { PHONE_CONTAINER_PADDING } from '../../constants/layout';
import { DEFAULT_FONT_SIZE, ROW_RATIO, rowHeightAt, terminalFontPx } from '../fontSizeManager';

export const PHONE_QUERY = '(pointer: coarse), (max-width: 600px)';

/**
 * The narrowest each column beside a landscape terminal gets: the tree on the
 * left and the side pane on the right have to stay usable, so a terminal that
 * would leave them less is cut to the width instead of the height.
 */
export const PHONE_SIDE_MIN = 160;

/** The keys' one row under a landscape terminal, its top edge included (App.tsx hands it to the styles). */
export const PHONE_LANDSCAPE_KEYS = 27;

/**
 * tmux's status line under the grid: the desktop's line in its small type,
 * 80% of the phone's terminal font (styles/phone.css mirrors it), on a row
 * at least this tall: a phone's 6 to 9px of type fits it.
 */
export const PHONE_STATUS_HEIGHT = 12;

/** The status line's type, as a part of the terminal's. */
const PHONE_STATUS_TYPE = 0.8;

/**
 * The status line's row for a terminal font of `fontSize` px: the row its
 * type is drawn on, as the terminal's rows are, so a tablet's larger type is
 * not cut top and bottom; never under `PHONE_STATUS_HEIGHT`.
 */
export function phoneStatusHeight(fontSize: number): number {
  return Math.max(PHONE_STATUS_HEIGHT, rowHeightAt(fontSize * PHONE_STATUS_TYPE));
}

/** The default window a phone asks for; tmux's status line is drawn as a 25th row. */
export const PHONE_COLS = 80;
export const PHONE_ROWS = 24;

const MIN_PHONE_COLS = 40;
const MAX_PHONE_COLS = 160;
const MIN_PHONE_ROWS = 12;
const MAX_PHONE_ROWS = 48;

/**
 * The grid a phone asks tmux for at terminal text size `fontPx`: 80 x 24 at
 * `DEFAULT_FONT_SIZE`, scaling inversely with `fontPx` so making text bigger
 * fits fewer columns and rows and enlarges the terminal glyphs.
 */
export function phoneGridSize(fontPx = DEFAULT_FONT_SIZE): { cols: number; rows: number } {
  const scale = (fontPx > 0 ? fontPx : DEFAULT_FONT_SIZE) / DEFAULT_FONT_SIZE;
  return {
    cols: Math.min(MAX_PHONE_COLS, Math.max(MIN_PHONE_COLS, Math.round(PHONE_COLS / scale))),
    rows: Math.min(MAX_PHONE_ROWS, Math.max(MIN_PHONE_ROWS, Math.round(PHONE_ROWS / scale))),
  };
}

export interface PhoneCell {
  /** Cell width in CSS px: `containerWidth / cols`, exactly. */
  cellWidth: number;
  /** letter-spacing that brings the font's advance up to `cellWidth`. */
  cellGap: number;
  /** The terminal font size, in px, that fits a cell. */
  fontSize: number;
  /** Row height in whole px. */
  rowHeight: number;
}

/**
 * The cell that fits `cols` columns into `containerWidth`, exactly: the grid
 * spans the screen edge to edge.
 *
 * `advancePerPx` is the terminal font's advance per pixel of font size (about
 * 0.6 for FiraCode): the font is the largest whose advance fits the cell, and
 * the gap pads the rest. The cell is not floored to a device pixel: that
 * left up to a pixel per column unused, which on a 3x phone was a 26px band
 * of nothing beside the grid.
 */
export function phoneCell(
  containerWidth: number,
  advancePerPx: number,
  cols = PHONE_COLS,
): PhoneCell {
  const cellWidth = containerWidth / cols;
  const fontSize = Math.floor((cellWidth / advancePerPx) * 10) / 10;
  return {
    cellWidth,
    cellGap: cellWidth - fontSize * advancePerPx,
    fontSize,
    rowHeight: rowHeightAt(fontSize),
  };
}

/**
 * The cell for a phone held sideways: `grid.rows` rows of grid, the status
 * line, the container's padding, the room a theme's inner pane padding takes
 * (`room`) and the keys' row (when there is one) fill `height`, and the
 * `grid.cols` columns that gives are as wide as they come, unless that would
 * leave either column beside them narrower than [`PHONE_SIDE_MIN`], when the
 * cell is the one that fits the width left.
 *
 * `height` is the app body's, under the tab strip, with no keyboard up: the
 * keyboard scrolls the terminal (App's cursor follow), it does not shrink
 * the type.
 */
export function phoneLandscapeCell(
  width: number,
  height: number,
  advancePerPx: number,
  keyRow = true,
  room: { width: number; height: number } = { width: 0, height: 0 },
  grid: { cols: number; rows: number } = { cols: PHONE_COLS, rows: PHONE_ROWS },
): PhoneCell {
  const { cols, rows } = grid;
  const keys = keyRow ? PHONE_LANDSCAPE_KEYS : 0;
  const chrome = PHONE_CONTAINER_PADDING + keys + room.height;
  const picture = (font: number) => rowHeightAt(font) * rows + phoneStatusHeight(font);
  let fontSize = Math.floor(((height - chrome - PHONE_STATUS_HEIGHT) / rows / ROW_RATIO) * 10) / 10;
  while (fontSize > 1 && picture(fontSize) + chrome > height) {
    fontSize = Math.round((fontSize - 0.1) * 10) / 10;
  }
  const byHeight = fontSize * advancePerPx;
  const gridWidth = width - 2 * PHONE_SIDE_MIN - 2 * PHONE_CONTAINER_PADDING - room.width;
  const byWidth = Math.max(0, gridWidth) / cols;
  if (byWidth < byHeight) return phoneCell(gridWidth, advancePerPx, cols);
  return {
    cellWidth: byHeight,
    cellGap: 0,
    fontSize,
    rowHeight: rowHeightAt(fontSize),
  };
}

/** The root's terminal font size in px: what a measurement on the body used. */
export function rootFontPx(): number {
  return terminalFontPx(document.documentElement) || DEFAULT_FONT_SIZE;
}

export function phoneMediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(PHONE_QUERY)
    : null;
}
