/**
 * Shift held, a drag in a stack is about the stack itself
 * (domain/stackFold.ts). A folded card over the open row leaves the stack:
 * a ghost of the pane, its header too, shows the half of the pane under the
 * pointer it would take (`sideOf`), and the release puts it there. A pane of
 * the open row (one of several) over the fold area joins the stack: a ghost
 * card shows the slot nearest the pointer while the cards make room for it,
 * and the release folds it in there. Both are verbs tmux lacks, which the
 * monitor rewrites into one batch (`layout::stack_shift` in tmuxy-core).
 */

import type { TmuxPane } from '../../domain/client';
import type { PaneId } from '../../domain/ids';
import type { PaneTree } from '../../domain/wire';
import { paneBox, type Side } from '../../domain/paneGeometry';
import { NO_SLACK } from '../../domain/paneSlack';
import { foldOf } from '../../domain/stackFold';
import { TmuxOp } from '../../domain/commands';
import { isCard, rowDragOf, slotNear, type DrawnGrid, type StackDrag } from './stackDrop';
import { sideOf } from './groupDrop';

/** Where a Shift drag in a stack would land: beside a pane of the open row, or a slot of the fold area. */
export type StackShift =
  | { kind: 'leave'; targetId: PaneId; side: Side }
  | { kind: 'join'; slot: number };

/**
 * The drag of a pane of a stack's open row that could join the fold area:
 * its row among the first-level rows. Null when the pane is folded, or
 * alone in the open row (the stack would have no open row left).
 */
export function stackJoinDragOf(
  tree: PaneTree | null | undefined,
  panes: readonly TmuxPane[],
  dragged: PaneId,
): StackDrag | null {
  if (isCard(panes, dragged)) return null;
  const drag = rowDragOf(tree, dragged);
  if (!drag || drag.rows[drag.from].length < 2) return null;
  const folded = (id: PaneId) => isCard(panes, id);
  return drag.rows.some((row, k) => k !== drag.from && row.every(folded)) ? drag : null;
}

/**
 * Where a Shift drag in a stack is, the pointer at `x`, `y` (container px)
 * over `under`: a folded card of a row of its own (`card`) over a pane of
 * the open row leaves beside it; a pane of the open row (`open`) over the
 * fold area joins at the slot nearest the pointer. Null anywhere else.
 */
export function stackShiftAt(
  card: StackDrag | null,
  open: StackDrag | null,
  grid: DrawnGrid,
  under: PaneId | null,
  x: number,
  y: number,
): StackShift | null {
  if (card && card.rows[card.from].length === 1 && under) {
    const target = grid.panes.find((p) => p.tmuxId === under);
    if (!target || foldOf(target)) return null;
    const box = paneBox(
      target,
      grid.charWidth,
      grid.charHeight,
      grid.origin.x,
      grid.origin.y,
      (grid.slack ?? NO_SLACK).panes.get(target.tmuxId),
    );
    return { kind: 'leave', targetId: target.tmuxId, side: sideOf(box, x, y) };
  }
  if (open) {
    const slot = slotNear(open.rows, grid, x, y);
    return slot ? { kind: 'join', slot: slot.slot } : null;
  }
  return null;
}

/** What the release does. */
export const stackShiftOp = (shift: StackShift, dragged: PaneId): TmuxOp =>
  shift.kind === 'leave'
    ? TmuxOp.StackLeave({ paneId: dragged, targetId: shift.targetId, side: shift.side })
    : TmuxOp.StackJoin({ paneId: dragged, slot: shift.slot });

/** Whether two answers say the same: the cues need not change. */
export const sameStackShift = (a: StackShift | null, b: StackShift | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    (a.kind === 'leave'
      ? b.kind === 'leave' && a.targetId === b.targetId && a.side === b.side
      : b.kind === 'join' && a.slot === b.slot));
