/**
 * A drag in a tab whose layout has drags of its own (domain/layoutDrag.ts):
 * the pointer turned into cells for the layout to answer, and its answer
 * into the line on screen and the command a release sends
 * (`TmuxOp.LayoutDrop`, which the core rewrites into one batch).
 */

import type { TmuxPane } from '../../domain/client';
import type { PaneId } from '../../domain/ids';
import { STAYS, type LayoutDrag } from '../../domain/layoutDrag';
import type { PaneTree } from '../../domain/wire';
import { fractionalCells } from '../../domain/cellGeometry';
import { cellsOf, paneBox, type GridOffset } from '../../domain/paneGeometry';
import type { GridSlack } from '../../domain/paneSlack';

/** A pane being dragged in such a tab: its layout's rules, and the panes it lifts. */
export interface LayoutPaneDrag {
  rules: LayoutDrag;
  tree: PaneTree | null;
  lifted: readonly PaneId[];
}

/** Where a release would put it, and the line that shows it, in the pane area's pixels. */
export interface DrawnDrop {
  place: number;
  line: { left: number; top: number; width: number };
}

/** Where the panes of the drag are drawn, as PaneLayout draws them. */
export interface DrawnGrid {
  panes: readonly TmuxPane[];
  charWidth: number;
  charHeight: number;
  origin: GridOffset;
  slack: GridSlack;
}

/** The line's thickness, in pixels. */
export const DROP_LINE_PX = 3;

/** The drag of `dragged` under a layout's rules; null when it is dragged as in any tab. */
export function layoutDragOf(
  rules: LayoutDrag | undefined,
  tree: PaneTree | null,
  panes: readonly TmuxPane[],
  dragged: PaneId,
): LayoutPaneDrag | null {
  const lifted = rules?.lifts({ panes, tree, dragged });
  return rules && lifted ? { rules, tree, lifted } : null;
}

const boxIn = (grid: DrawnGrid) => (pane: TmuxPane) =>
  paneBox(
    pane,
    grid.charWidth,
    grid.charHeight,
    grid.origin.x,
    grid.origin.y,
    grid.slack.panes.get(pane.tmuxId),
  );

/** The cell at `x`, `y`: within the pane drawn there, whose card a theme's padding may have grown. */
function cellAt(grid: DrawnGrid, x: number, y: number) {
  const boxOf = boxIn(grid);
  for (const pane of grid.panes) {
    const b = boxOf(pane);
    if (x < b.left || x >= b.left + b.width || y < b.top || y >= b.top + b.height) continue;
    const cells = cellsOf(pane);
    return {
      x: cells.x - 0.5 + ((x - b.left) / b.width) * (cells.width + 1),
      y: cells.y + ((y - b.top) / b.height) * cells.height,
    };
  }
  return {
    x: fractionalCells(x - grid.origin.x, grid.charWidth),
    y: fractionalCells(y - grid.origin.y, grid.charHeight),
  };
}

/**
 * The drop with the pointer at `x`, `y` (container px): `STAYS` where a release
 * changes nothing, null where the layout has none.
 */
export function layoutDropAt(
  drag: LayoutPaneDrag,
  dragged: PaneId,
  grid: DrawnGrid,
  x: number,
  y: number,
): DrawnDrop | typeof STAYS | null {
  const scene = { panes: grid.panes, tree: drag.tree, dragged };
  const drop = drag.rules.drop(scene, cellAt(grid, x, y));
  if (!drop || drop === STAYS) return drop;
  const { along, edge } = drop.line;
  const boxes = grid.panes.filter((p) => along.includes(p.tmuxId)).map(boxIn(grid));
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((b) => b.left));
  const at =
    edge === 'top'
      ? Math.min(...boxes.map((b) => b.top))
      : Math.max(...boxes.map((b) => b.top + b.height));
  const width = Math.max(...boxes.map((b) => b.left + b.width)) - left;
  return { place: drop.place, line: { left, top: at - DROP_LINE_PX / 2, width } };
}

/** Whether two drops say the same: the line need not move. */
export const sameDrop = (a: DrawnDrop | null, b: DrawnDrop | null) =>
  a === b || (a !== null && b !== null && a.place === b.place && a.line.top === b.line.top);
