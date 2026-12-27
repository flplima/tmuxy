/**
 * A folded card of a stack dragged among the cards of its fold area
 * (domain/stackFold.ts): no swap, a move. While the pointer is over the
 * fold area a 3px accent line shows the slot between the two cards the row
 * would go between, the one nearest the pointer, so a card a thin edge wide
 * needs no aim; on release the row moves there (`TmuxOp.StackMove`, which
 * the core rewrites into one batch: `layout::row_move` in tmuxy-core). A
 * row of two panes side by side is one card: dragged by either half, it
 * moves whole.
 */

import type { TmuxPane } from '../../domain/client';
import type { PaneId } from '../../domain/ids';
import type { PaneTree } from '../../domain/wire';
import { paneBox, type GridOffset, type PaneBox } from '../../domain/paneGeometry';
import { NO_SLACK, type GridSlack } from '../../domain/paneSlack';
import { foldOf } from '../../domain/stackFold';
import { TmuxOp } from '../../domain/commands';

/** A folded row being dragged: its stack's first-level rows, top to bottom, and which it is. */
export interface StackDrag {
  rows: PaneId[][];
  from: number;
}

/** Where the row would go: before the row now at `slot` (the row count for after the last), and its line. */
export interface StackSlot {
  slot: number;
  line: { left: number; top: number; width: number };
}

/** The line's thickness, in pixels. */
export const SLOT_LINE_PX = 3;

const leaves = (tree: PaneTree): PaneId[] =>
  typeof tree === 'string' ? [tree] : tree.children.flatMap(leaves);

/** `dragged`'s row among the first-level rows of a stack's `tree`; null when the window is not rows. */
export function rowDragOf(tree: PaneTree | null | undefined, dragged: PaneId): StackDrag | null {
  if (!tree || typeof tree === 'string' || !tree.vertical) return null;
  const rows = tree.children.map(leaves);
  const from = rows.findIndex((row) => row.includes(dragged));
  return from < 0 ? null : { rows, from };
}

/** Whether pane `id` is a folded card of a stack. */
export const isCard = (panes: readonly TmuxPane[], id: PaneId): boolean =>
  panes.some((p) => p.tmuxId === id && foldOf(p));

/**
 * The drag of a folded card: `dragged`'s row among the first-level rows of a
 * stack's `tree`. Null when the window is not rows, or the pane is not
 * folded (the open row is dragged as any pane is).
 */
export function stackDragOf(
  tree: PaneTree | null | undefined,
  panes: readonly TmuxPane[],
  dragged: PaneId,
): StackDrag | null {
  return isCard(panes, dragged) ? rowDragOf(tree, dragged) : null;
}

/** Where the panes of the drag are drawn, as PaneLayout draws them. */
export interface DrawnGrid {
  panes: readonly TmuxPane[];
  charWidth: number;
  charHeight: number;
  origin: GridOffset;
  slack?: GridSlack;
}

/** A row's box: the union of its panes' drawn boxes. */
function rowBox(row: PaneId[], grid: DrawnGrid): (PaneBox & { folded: boolean }) | null {
  const panes = row.flatMap((id) => grid.panes.find((p) => p.tmuxId === id) ?? []);
  if (panes.length !== row.length) return null;
  const slack = grid.slack ?? NO_SLACK;
  const boxes = panes.map((p) =>
    paneBox(
      p,
      grid.charWidth,
      grid.charHeight,
      grid.origin.x,
      grid.origin.y,
      slack.panes.get(p.tmuxId),
    ),
  );
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
    folded: panes.every((p) => foldOf(p)),
  };
}

/**
 * The slot nearest the pointer (`x`, `y`, container px) while it is over a
 * run of folded rows (half a row's height of give above and below): one of
 * the places between, above or below that run's cards, the open row's edge
 * included. Null off the fold area.
 */
export function slotNear(
  rowIds: PaneId[][],
  grid: DrawnGrid,
  x: number,
  y: number,
): StackSlot | null {
  const boxes = rowIds.map((row) => rowBox(row, grid));
  if (boxes.some((b) => b === null)) return null;
  const rows = boxes as NonNullable<(typeof boxes)[number]>[];
  const give = grid.charHeight / 2;
  // The run of folded rows the pointer is over: its first row and one past its last.
  let first = -1;
  let end = -1;
  for (let k = 0; k < rows.length; k++) {
    if (!rows[k].folded) continue;
    let last = k;
    while (last + 1 < rows.length && rows[last + 1].folded) last++;
    const top = rows[k].top - give;
    const bottom = rows[last].top + rows[last].height + give;
    const box = rows[k];
    if (y >= top && y < bottom && x >= box.left && x < box.left + box.width) {
      first = k;
      end = last + 1;
      break;
    }
    k = last;
  }
  if (first < 0) return null;
  const edgeY = (s: number) =>
    s < rows.length ? rows[s].top : rows[s - 1].top + rows[s - 1].height;
  let slot = first;
  for (let s = first + 1; s <= end; s++) {
    if (Math.abs(edgeY(s) - y) < Math.abs(edgeY(slot) - y)) slot = s;
  }
  const under = rows[Math.min(slot, rows.length - 1)];
  return {
    slot,
    line: { left: under.left, top: edgeY(slot) - SLOT_LINE_PX / 2, width: under.width },
  };
}

/**
 * The slot a folded card's drag would move its row to (`slotNear`); null
 * off the fold area, and on the two slots either side of the dragged row
 * itself, which would move nothing.
 */
export function stackSlotAt(
  drag: StackDrag,
  grid: DrawnGrid,
  x: number,
  y: number,
): StackSlot | null {
  const slot = slotNear(drag.rows, grid, x, y);
  return slot && slot.slot !== drag.from && slot.slot !== drag.from + 1 ? slot : null;
}

/** The panes the drag lifts: the dragged row's, both halves of a row side by side. */
export const liftedPanes = (drag: StackDrag): PaneId[] => drag.rows[drag.from];

/** What the release does: the row moved to its slot, by the pane it was dragged by. */
export const stackMoveOp = (slot: StackSlot, dragged: PaneId): TmuxOp =>
  TmuxOp.StackMove({ paneId: dragged, slot: slot.slot });

/** Whether two slots say the same: the line need not move. */
export const sameSlot = (a: StackSlot | null, b: StackSlot | null) =>
  a === b || (a !== null && b !== null && a.slot === b.slot && a.line.top === b.line.top);
