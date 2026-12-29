/**
 * Where `select-pane -L/-R/-U/-D` and the nav keys (`tmuxy nav`) take the
 * focus, worked out as tmux does.
 */

import { groupMembers, type TmuxPane } from '../client';
import type { TmuxOpOf } from '../commands';
import type { PaneId } from '../ids';
import { focusPatch } from './paneOps';
import { FOCUS_STAYS, type PredictContext, type PredictResult } from './predict';
import type { TmuxSnapshot } from './types';

type Direction = TmuxOpOf<'Navigate'>['direction'];

export function predictNavigate(
  op: TmuxOpOf<'Navigate'>,
  snapshot: TmuxSnapshot,
  ctx: PredictContext,
): PredictResult | null {
  const activePaneId = snapshot.activePaneId;
  const activePane = snapshot.panes.find((p) => p.tmuxId === activePaneId);
  if (!activePane) return null;

  const windowPanes = snapshot.panes.filter((p) => p.windowId === activePane.windowId);
  const zoomed = isZoomed(snapshot, windowPanes, activePane);
  const navKeySideways = op.script && (op.direction === 'L' || op.direction === 'R');
  const targetId = findNeighbour(
    windowPanes,
    activePane,
    op.direction,
    ctx.paneActivationOrder,
    !zoomed && !navKeySideways,
  );
  if (targetId) {
    return {
      patch: focusPatch(targetId),
      meta: { targetPaneId: targetId, previousActivePaneId: activePaneId },
    };
  }
  const unknown = navKeySideways ? hasMemberThatWay(snapshot, activePane, op.direction) : zoomed;
  return unknown ? null : FOCUS_STAYS;
}

/**
 * Whether the pane covers the others of its window: tmux looks for a zoomed
 * pane's neighbours in the layout under it, which is not known here. A zoom
 * only predicted so far has the pane's size and not yet the window's flag.
 */
function isZoomed(
  snapshot: TmuxSnapshot,
  windowPanes: ReadonlyArray<TmuxPane>,
  pane: TmuxPane,
): boolean {
  if (snapshot.windows.find((w) => w.id === pane.windowId)?.zoomed) return true;
  const inside = (p: TmuxPane) =>
    p.x >= pane.x &&
    p.y >= pane.y &&
    p.x + p.width <= pane.x + pane.width &&
    p.y + p.height <= pane.y + pane.height;
  return windowPanes.length > 1 && windowPanes.every(inside);
}

/** Whether a sideways nav key steps to another member of the pane's group first. */
function hasMemberThatWay(snapshot: TmuxSnapshot, pane: TmuxPane, direction: Direction): boolean {
  if (!pane.groupId) return false;
  const members = groupMembers(snapshot.panes, pane.groupId);
  const at = members.indexOf(pane.tmuxId) + (direction === 'L' ? -1 : 1);
  return at >= 0 && at < members.length;
}

/** A pane's extent along the direction of a move, and across it. */
function extents(pane: TmuxPane, direction: Direction) {
  const horizontal = { from: pane.x, size: pane.width };
  const vertical = { from: pane.y, size: pane.height };
  return direction === 'L' || direction === 'R'
    ? { along: horizontal, across: vertical }
    : { along: vertical, across: horizontal };
}

/**
 * The pane a move from `current` lands on: tmux's window_pane_find_*
 * algorithm, the edge a candidate must touch, an overlap across it, and the
 * most recently used of several. `wraps` has a move off the window come in at
 * the opposite edge, as `select-pane` does; the nav keys stop at the left and
 * right ones, where a sidebar would be.
 */
function findNeighbour(
  windowPanes: ReadonlyArray<TmuxPane>,
  current: TmuxPane,
  direction: Direction,
  paneActivationOrder: ReadonlyArray<PaneId>,
  wraps: boolean,
): PaneId | null {
  const { along, across } = extents(current, direction);
  const ends = (e: { from: number; size: number }) => e.from + e.size;
  const all = windowPanes.map((p) => extents(p, direction).along);
  const first = Math.min(...all.map((e) => e.from));
  const last = Math.max(...all.map(ends));

  let touches: (candidate: { from: number; size: number }) => boolean;
  if (direction === 'L' || direction === 'U') {
    const edge = wraps && along.from === first ? last : along.from - 1;
    touches = (candidate) => ends(candidate) === edge;
  } else {
    const edge = wraps && ends(along) === last ? first : ends(along) + 1;
    touches = (candidate) => candidate.from === edge;
  }

  const candidates = windowPanes.filter((pane) => {
    if (pane.tmuxId === current.tmuxId) return false;
    const other = extents(pane, direction);
    return (
      touches(other.along) &&
      axisOverlap(across.from, ends(across), other.across.from, ends(other.across) - 1)
    );
  });
  const recent = paneActivationOrder.find((id) => candidates.some((p) => p.tmuxId === id));
  return recent ?? candidates[0]?.tmuxId ?? null;
}

function axisOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return (
    (bStart < aStart && bEnd > aEnd) ||
    (bStart >= aStart && bStart <= aEnd) ||
    (bEnd >= aStart && bEnd <= aEnd)
  );
}
