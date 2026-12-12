/**
 * A Shift drag in a stack (machines/drag/stackShift), as the pane area moves
 * for it. While a pane is over the fold area to join it, the cards make room
 * for it at the slot (`foldRoom`): each card drawn where the join will put
 * it, on the cue's clock (`.pane-stack-room`, styles/pane-stack.css), and
 * held there after the release until the layout the join asked for comes,
 * which puts them there. When that layout comes, every pane it moves rides
 * the pane clock (`--transition-pane-enter`, as a split's do): the row that
 * left opens out of its card into its half, or the pane that joined folds
 * into its card, while the open row gives up or takes back the room.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import type { TmuxPane } from '../domain/client';
import type { PaneTree } from '../domain/wire';
import { foldRoom, sameFold, type PaneFold } from '../domain/stackFold';
import { useAppSelector } from '../machines/appHooks';
import { selectDraggedPaneId, selectStackShift } from '../machines/selectors/layout';
import type { StackShift } from '../machines/drag/stackShift';

/** How long after the release the layout it asked for is waited for. */
const LANDING_MS = 1000;

interface Held {
  shift: StackShift;
  /** The layout the drag was over, to tell when the one it asked for has come. */
  tree: string;
  /** When the drag was released; null while it is held. */
  released: number | null;
}

export interface StackShiftMotion {
  /** The panes as drawn: the cards where a join puts them while it is pending. */
  panes: TmuxPane[];
  /** The cards drawn somewhere else than tmux has them, making room. */
  room: ReadonlySet<string>;
  /** The card a join would take, while the pane is over the fold area. */
  card: Omit<PaneFold, 'half'> | null;
  /** The layout a Shift drop in a stack asked for has come: its moves ride the pane clock. */
  landing: boolean;
}

export function useStackShiftMotion(panes: TmuxPane[], tree: PaneTree | null): StackShiftMotion {
  const shift = useAppSelector(selectStackShift);
  const dragging = useAppSelector(selectDraggedPaneId) !== null;
  const key = tree ? JSON.stringify(tree) : '';
  const held = useRef<Held | null>(null);
  // Render phase, idempotent: the drag's answer, kept past the release, and
  // when the release came.
  if (dragging) held.current = shift ? { shift, tree: key, released: null } : null;
  else if (held.current?.released === null) held.current.released = performance.now();
  const h = held.current;
  const fresh = h !== null && (h.released === null || performance.now() - h.released < LANDING_MS);
  const pending = fresh && h.tree === key;
  const landing = fresh && !dragging && h.tree !== key;
  const slot = pending && h.shift.kind === 'join' ? h.shift.slot : null;

  const room = useMemo(
    () => (slot === null ? null : foldRoom(panes, tree, slot)),
    [panes, tree, slot],
  );
  const drawn = useMemo(() => {
    const moved = new Set<string>();
    if (!room) return { panes, moved };
    const shown = panes.map((p) => {
      const fold = room.folds.get(p.tmuxId);
      if (!fold || sameFold(fold, p.fold)) return p;
      moved.add(p.tmuxId);
      return { ...p, y: fold.row + 1, fold };
    });
    return { panes: shown, moved };
  }, [panes, room]);

  useLayoutEffect(() => {
    if (!dragging && h && (landing || !fresh)) held.current = null;
  });

  return useMemo(
    () => ({
      panes: drawn.panes,
      room: drawn.moved,
      card: dragging && room ? room.card : null,
      landing,
    }),
    [drawn, dragging, room, landing],
  );
}
