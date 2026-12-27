/**
 * A stack's row moved among its cards (machines/drag/stackDrop): every card
 * slides to its new place on the pane clock (`--transition-pane-size`, the
 * layout's own box transition) and takes its new step back with it. The
 * cards that make room hide their title while they move, so no title
 * crosses another (`.pane-stack-sliding`, styles/pane-stack.css); the row
 * that was carried keeps its own. The class comes off when the card's box
 * transition ends, as a morph's does (`onMorphEnd`).
 */

import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { TmuxPane } from '../domain/client';
import type { PaneId } from '../domain/ids';
import { foldOf } from '../domain/stackFold';
import { useAppSelector } from '../machines/appHooks';
import { selectStackLifted, selectStackSlot } from '../machines/selectors/layout';
import { morphFallbackMs, onMorphEnd } from './PaneLayoutMorph';

interface Slide {
  unlisten?: () => void;
  timer?: number;
}

/** A folded card's drag: the panes it lifts (faint, kept in place), and the cards sliding after a move. */
export interface StackMotion {
  lifted: readonly PaneId[] | null;
  sliding: ReadonlySet<string>;
}

/**
 * The classes a pane takes from a stack's move: lifted while carried, sliding
 * while it makes room, and making room for a pane a Shift drag would fold in
 * (`room`, components/stackShiftMotion.ts).
 */
export function stackMotionClasses(
  id: PaneId,
  motion: StackMotion,
  room: ReadonlySet<string>,
): string[] {
  const classes: string[] = [];
  if (motion.lifted?.includes(id)) classes.push('pane-stack-lifted');
  if (motion.sliding.has(id)) classes.push('pane-stack-sliding');
  if (room.has(id)) classes.push('pane-stack-room');
  return classes;
}

/**
 * The cards sliding to make room: folded before and after the change, a
 * different row of the fold area now, after a drag released on a slot, and
 * not the row it carried (kept until the layout the move asked for comes).
 */
export function useStackSlide(
  containerRef: RefObject<HTMLElement | null>,
  panes: readonly TmuxPane[],
  enabled: boolean,
  bump: () => void,
): StackMotion {
  const lifted = useAppSelector(selectStackLifted);
  const toSlot = useAppSelector(selectStackSlot) !== null;
  const rows = useRef(new Map<PaneId, number>());
  const carried = useRef<readonly PaneId[]>([]);
  const sliding = useRef(new Map<string, Slide>());
  if (lifted) carried.current = toSlot ? lifted : [];

  // Render phase, idempotent: only adds, keyed by pane.
  const now = new Map<PaneId, number>();
  let moved = false;
  for (const p of panes) {
    const row = foldOf(p)?.row;
    if (row === undefined) continue;
    now.set(p.tmuxId, row);
    const was = rows.current.get(p.tmuxId);
    if (was === undefined || was === row) continue;
    moved = true;
    const making = enabled && !lifted && carried.current.length > 0;
    if (making && !carried.current.includes(p.tmuxId) && !sliding.current.has(p.tmuxId)) {
      sliding.current.set(p.tmuxId, {});
    }
  }

  useLayoutEffect(() => {
    rows.current = now;
    if (moved && !lifted) carried.current = [];
    for (const [id, slide] of sliding.current) {
      if (slide.timer !== undefined) continue;
      const node = containerRef.current?.querySelector<HTMLElement>(`[data-pane-id="${id}"]`);
      const finish = () => {
        slide.unlisten?.();
        clearTimeout(slide.timer);
        sliding.current.delete(id);
        bump();
      };
      if (node) slide.unlisten = onMorphEnd(node, finish);
      slide.timer = window.setTimeout(
        finish,
        morphFallbackMs(node ?? containerRef.current ?? document.documentElement),
      );
    }
  });

  // The same set while the same cards slide, so the classes are not worked out again.
  const ids = [...sliding.current.keys()].join(' ');
  const slidingIds = useMemo(() => new Set(ids.split(' ').filter(Boolean)), [ids]);
  return useMemo(() => ({ lifted, sliding: slidingIds }), [lifted, slidingIds]);
}
