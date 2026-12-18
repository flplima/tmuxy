import type { TmuxPane } from './client';
import type { WindowId } from './ids';
import type { PaneFold } from './stackFold';

/** A side of a pane: where a pane goes beside another. */
export type Side = 'left' | 'right' | 'up' | 'down';

/**
 * The pane grid in pixels: where a pane, a divider and the grid itself sit,
 * from tmux's cell geometry. Every surface that draws or hit-tests the grid
 * (PaneLayout and its morph, the dividers, the status line, the zoom
 * observer, the drag machine) takes the convention from here.
 *
 * Mosaic invariant — every pane occupies one extra cell in each axis beyond
 * its tmux content size; that extra cell is the border, split into two halves
 * shared with the neighbour on each side (or with the grid edge):
 *
 *   width  = charWidth  * (pane.width  + 1)
 *   height = charHeight * (pane.height + 1)   // the +1 row is the header
 *
 * Each pane is shifted half a cell left (for the shared vertical border) and
 * one full cell up (the header row, which under `pane-border-status top` lives
 * in tmux's separator row at y-1). Adjacent panes' rectangles therefore meet
 * exactly — left.right === right.left and top.bottom === bottom.top — so their
 * 1px outlines coincide and the grid reads as a single connected frame with no
 * gaps between panes.
 */

export interface PaneBoxInput {
  x: number;
  y: number;
  width: number;
  height: number;
  /** A folded row of a stack: drawn on its card's rows of the fold area (domain/stackFold.ts). */
  fold?: PaneFold;
}

export interface PaneBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * A pane card's share of a theme's inner padding (domain/paneSlack.ts): how
 * far its edges move, and how much it grows, per axis, in pixels.
 */
export interface PaneSlack {
  beforeX: number;
  extraX: number;
  beforeY: number;
  extraY: number;
}

/** A point in the pane container, in pixels. */
export interface GridOffset {
  x: number;
  y: number;
}

/**
 * The outline every pane draws outside its own box (`.pane-layout-item`'s
 * `outline` in styles/pane-layout.css); the grid hangs this far down so the
 * top edge's outline is on screen.
 */
export const PANE_OUTLINE_PX = 1;

/**
 * A pane's pixel rectangle in the layout (see the module note), grown by its
 * share of a theme's inner padding (`slack`, domain/paneSlack.ts).
 *
 * The topmost pane can report y=0 (no separator row above it — some tiled
 * layouts do this). Such a pane has no header row to hoist, so the vertical
 * shift is clamped to 0; otherwise it would render a full cell above the grid.
 *
 * A folded row of a stack is drawn on its card's rows of the fold area
 * instead of tmux's lines, and takes no share of the padding's height.
 */
export function paneBox(
  pane: PaneBoxInput,
  charWidth: number,
  charHeight: number,
  offsetX = 0,
  offsetY = 0,
  slack?: PaneSlack,
): PaneBox {
  const headerRows = pane.y > 0 ? 1 : 0;
  const { fold } = pane;
  return {
    left: offsetX + (pane.x - 0.5) * charWidth + (slack?.beforeX ?? 0),
    top: fold
      ? offsetY + fold.row * charHeight
      : offsetY + (pane.y - headerRows) * charHeight + (slack?.beforeY ?? 0),
    width: (pane.width + 1) * charWidth + (slack?.extraX ?? 0),
    height: fold
      ? fold.rows * charHeight
      : (pane.height + headerRows) * charHeight + (slack?.extraY ?? 0),
  };
}

/** The row under a pane's last, on screen: a folded row's card ends where its rows of the fold area do. */
export const paneBottom = (pane: PaneBoxInput): number =>
  pane.fold ? pane.fold.row + pane.fold.rows : pane.y + pane.height;

/**
 * A pane's content padding on each side: the half cell each pane reaches into
 * the tmux separator column, which centres the terminal text in its
 * +1-cell-wide box.
 */
export function paneContentPadding(charWidth: number): number {
  return charWidth / 2;
}

/**
 * A folded card of a stacked tab, drawn as its header alone: a pane with its
 * card's place (`fold`), or a one-row pane of a stacked tab (`stacked`) while
 * the fold is not yet worked out. A tiled tab's pane split down to one row
 * shows that row.
 */
export function isCollapsedPane(
  pane: { height: number; fold?: PaneFold },
  stacked = false,
): boolean {
  return pane.fold !== undefined || (stacked && pane.height <= 1);
}

/**
 * The grid's extent in cells: the far edges of the panes in the active
 * window — what the client draws and sizes its viewport against. Every
 * other window's panes (hidden group members, floats, sidebars, a tab left
 * at an older size) live in their own layouts and must not count, or the
 * client compares its viewport with a size it can never reach and asks tmux
 * for a resize on every update. Falls back to every pane when the active
 * window has none, and to the server's own numbers when there are no panes.
 */
export function gridExtent(
  panes: ReadonlyArray<Pick<TmuxPane, 'windowId' | 'x' | 'y' | 'width' | 'height' | 'fold'>>,
  activeWindowId: WindowId | null,
  fallback: { cols: number; rows: number },
): { cols: number; rows: number } {
  const inWindow = activeWindowId ? panes.filter((p) => p.windowId === activeWindowId) : [];
  const extent = inWindow.length > 0 ? inWindow : panes;
  if (extent.length === 0) return fallback;
  return {
    cols: Math.max(...extent.map((p) => p.x + p.width)),
    rows: Math.max(...extent.map(paneBottom)),
  };
}

/** The grid in pixels: its cells, and the room a theme's padding takes (domain/paneSlack.ts). */
export function gridPixelSize(
  cols: number,
  rows: number,
  charWidth: number,
  charHeight: number,
  slack: { width: number; height: number } = { width: 0, height: 0 },
): { width: number; height: number } {
  return { width: cols * charWidth + slack.width, height: rows * charHeight + slack.height };
}

/**
 * Centred across the container, never past its right edge (a transient tmux
 * width wider than the container), and hung one outline down. What is left of
 * the height goes below the grid, so no empty band opens between the tab strip
 * and the panes.
 */
export function centeringOffset(containerWidth: number, gridWidth: number): GridOffset {
  const ideal = (containerWidth - gridWidth) / 2;
  return { x: Math.max(0, Math.min(ideal, containerWidth - gridWidth)), y: PANE_OUTLINE_PX };
}

/** A divider between panes, in cells: `axisPos` is its row (`h`) or column (`v`). */
export interface DividerSpan {
  orientation: 'h' | 'v';
  axisPos: number;
  start: number;
  end: number;
}

/**
 * A divider's hit area, `thickness` pixels across, centred on the separator.
 * A horizontal one runs along the header row it borders; a vertical one is
 * centred in the 1-charWidth separator column (its visible line sits at the
 * column's midpoint) and reaches up through the header row above it.
 */
export function dividerBox(
  div: DividerSpan,
  charWidth: number,
  charHeight: number,
  offset: GridOffset,
  thickness: number,
): PaneBox {
  if (div.orientation === 'h') {
    return {
      left: offset.x + div.start * charWidth,
      top: offset.y + div.axisPos * charHeight - thickness / 2,
      width: (div.end - div.start) * charWidth,
      height: thickness,
    };
  }
  const top = Math.max(0, div.start - 1);
  return {
    left: offset.x + div.axisPos * charWidth + charWidth / 2 - thickness / 2,
    top: offset.y + top * charHeight,
    width: thickness,
    height: (div.end - top) * charHeight,
  };
}

/**
 * The pane tmux has zoomed, identified by geometry: while a window is zoomed
 * tmux reports the zoomed pane spanning the whole grid while every other pane
 * keeps its pre-zoom box. Only the zoomed pane covers both corners (the
 * bottom-right pane of any layout touches the far one too). Null when no pane
 * spans the grid.
 */
export function findZoomedPane<P extends Pick<TmuxPane, 'x' | 'y' | 'width' | 'height'>>(
  panes: readonly P[],
): P | null {
  if (panes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxRight = 0;
  let maxBottom = 0;
  for (const p of panes) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxRight = Math.max(maxRight, p.x + p.width);
    maxBottom = Math.max(maxBottom, p.y + p.height);
  }
  return (
    panes.find(
      (p) => p.x <= minX && p.y <= minY && p.x + p.width >= maxRight && p.y + p.height >= maxBottom,
    ) ?? null
  );
}
