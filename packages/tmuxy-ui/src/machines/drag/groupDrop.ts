/**
 * Dragging panes into, within and out of a pane group.
 *
 * A group's header is divided into equal shares, one per member, so where a
 * pointer sits along a header names a place in the group's order by
 * arithmetic alone — the drag machine has no element to ask, and the bands
 * are derived from the same pane boxes the swap hit test uses, so they stay
 * right after a live swap has moved the panes.
 *
 * - A member dragged along its own group's header moves to the share under
 *   the pointer (`pane-group move`).
 * - An ungrouped pane dropped on another pane's header joins that pane's
 *   group, or forms one with it, at the gap nearest the pointer
 *   (`pane-group join`).
 * - A parked member dragged out of its header leaves the group: next to the
 *   pane it is dropped on, or as a tab of its own (`pane-group leave`).
 *
 * With Shift held the target is the whole pane, not its header row: a pane
 * dragged anywhere onto another joins that pane's group at its end
 * (`shiftJoinAt`), and a parked member's ghost takes the half of the pane it
 * would leave to (`splitHalf`).
 */

import type { TmuxPane, PaneGroup } from '../../domain/client';
import { paneBox, type GridOffset } from '../../domain/paneGeometry';
import { NO_SLACK, type GridSlack } from '../../domain/paneSlack';
import type { TabDrop } from './tabStripDrop';
import type { GroupId, PaneId } from '../../domain/ids';
import { TmuxOp, type Side } from '../../domain/commands';

/** A pane header's box, container-relative, with the members sharing it. */
export interface HeaderBand {
  paneId: PaneId;
  left: number;
  top: number;
  right: number;
  bottom: number;
  members: PaneId[];
}

/** Where a pane released over a header would go. */
export type GroupDrop =
  | { kind: 'order'; paneId: PaneId; from: number; index: number }
  | { kind: 'join'; anchorPaneId: PaneId; index: number };

/** The member list of the group a pane is in, or null when it is in none. */
export function groupOf(groups: Record<GroupId, PaneGroup>, paneId: PaneId): PaneId[] | null {
  for (const group of Object.values(groups)) {
    if (group.paneIds.includes(paneId)) return group.paneIds;
  }
  return null;
}

/** Each visible pane's header row: the top row of the box `findSwapTarget` hit-tests. */
export function headerBands(
  panes: TmuxPane[],
  groups: Record<GroupId, PaneGroup>,
  charWidth: number,
  charHeight: number,
  origin: GridOffset,
  slack: GridSlack = NO_SLACK,
): HeaderBand[] {
  return panes.map((pane) => {
    const box = paneBox(
      pane,
      charWidth,
      charHeight,
      origin.x,
      origin.y,
      slack.panes.get(pane.tmuxId),
    );
    return {
      paneId: pane.tmuxId,
      left: box.left,
      top: box.top,
      right: box.left + box.width,
      bottom: box.top + charHeight,
      members: groupOf(groups, pane.tmuxId) ?? [pane.tmuxId],
    };
  });
}

/**
 * The drop the pointer is over, or null when it is on no header or on one the
 * dragged pane cannot go to: its own lone header, or another group while it
 * still belongs to one (it has to leave first).
 */
export function groupDropAt(
  bands: HeaderBand[],
  draggedId: PaneId,
  draggedInGroup: boolean,
  x: number,
  y: number,
): GroupDrop | null {
  const band = bands.find((b) => x >= b.left && x < b.right && y >= b.top && y < b.bottom);
  if (!band) return null;
  const n = band.members.length;
  const share = (band.right - band.left) / n;
  const along = (x - band.left) / share;

  const from = band.members.indexOf(draggedId);
  if (from >= 0) {
    if (n < 2) return null;
    const index = Math.min(n - 1, Math.max(0, Math.floor(along)));
    return { kind: 'order', paneId: draggedId, from, index };
  }
  if (draggedInGroup) return null;
  const index = Math.min(n, Math.max(0, Math.round(along)));
  return { kind: 'join', anchorPaneId: band.paneId, index };
}

/**
 * A Shift drag's join: onto any part of another pane, the dragged pane joins
 * that pane's group (or makes one with it) as its last member. Null off every
 * pane, or while the dragged pane still belongs to a group (it has to leave
 * first).
 */
export function shiftJoinAt(
  groups: Record<GroupId, PaneGroup>,
  draggedId: PaneId,
  targetId: PaneId | null,
): GroupDrop | null {
  if (!targetId || groupOf(groups, draggedId)) return null;
  const members = groupOf(groups, targetId) ?? [targetId];
  return { kind: 'join', anchorPaneId: targetId, index: members.length };
}

/** A pane's place in cells. */
export interface CellBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The cells a pane joined beside `cells` on `side` takes, as tmux's
 * `join-pane` without `-l` splits them: the target keeps the larger half
 * when the new pane goes after it, the new pane takes it when it goes before
 * (`-b`), and the divider takes one cell between them.
 */
export function splitHalf(cells: CellBox, side: Side): CellBox {
  const across = side === 'left' || side === 'right';
  const span = across ? cells.width : cells.height;
  const after = Math.floor((span + 1) / 2) - 1;
  const first = span - 1 - after;
  const before = side === 'left' || side === 'up';
  const size = before ? first : after;
  const offset = before ? 0 : first + 1;
  return across
    ? { ...cells, x: cells.x + offset, width: size }
    : { ...cells, y: cells.y + offset, height: size };
}

/** Whether two drops name the same place. */
export function sameGroupDrop(a: GroupDrop | null, b: GroupDrop | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The op a group drop runs; null when the member is already there. */
export function groupDropOp(drop: GroupDrop, draggedId: PaneId): TmuxOp | null {
  if (drop.kind === 'order') {
    if (drop.index === drop.from) return null;
    return TmuxOp.GroupMove({ paneId: drop.paneId, index: drop.index });
  }
  return TmuxOp.GroupJoin({
    paneId: draggedId,
    anchorPaneId: drop.anchorPaneId,
    index: drop.index,
  });
}

/**
 * The side of a box the pointer is nearest, measured from its centre relative
 * to its size, so a tall pane splits above or below only near its ends.
 */
export function sideOf(
  box: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): Side {
  const dx = (x - (box.left + box.width / 2)) / Math.max(1, box.width);
  const dy = (y - (box.top + box.height / 2)) / Math.max(1, box.height);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/** Where a parked member dragged out of its group is released. */
export type LeaveDrop = { kind: 'beside'; paneId: PaneId; side: Side } | TabDrop;

/** The op that takes a member out of its group to `drop`. */
export function leaveOp(paneId: PaneId, drop: LeaveDrop): TmuxOp {
  if (drop.kind === 'beside') {
    return TmuxOp.GroupLeave({
      paneId,
      to: { kind: 'beside', target: drop.paneId, side: drop.side },
    });
  }
  // Over a tab: beside that window's active pane, which join-pane picks for a
  // window target.
  if (drop.kind === 'tab') {
    return TmuxOp.GroupLeave({
      paneId,
      to: { kind: 'beside', target: drop.windowId, side: 'right' },
    });
  }
  return TmuxOp.GroupLeave({ paneId, to: { kind: 'tab' } });
}
