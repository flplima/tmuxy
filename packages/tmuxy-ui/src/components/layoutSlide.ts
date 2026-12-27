/**
 * Panes moved by a drag under a layout's rules (machines/drag/layoutDrop):
 * every one slides to its new box on the pane clock
 * (`--transition-pane-size`, the layout's own box transition) and takes its
 * new look with it. The ones that make room hide their title while they
 * move, so no title crosses another (`.pane-making-room`,
 * styles/pane-look.css); those that were carried keep theirs. The class
 * comes off when the pane's box transition ends, as a morph's does
 * (`onMorphEnd`).
 */

import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { TmuxPane } from '../domain/client';
import type { PaneId } from '../domain/ids';
import { useAppSelector } from '../machines/appHooks';
import { selectLayoutDrop, selectLifted } from '../machines/selectors/layout';
import { morphFallbackMs, onMorphEnd } from './PaneLayoutMorph';

interface Slide {
  unlisten?: () => void;
  timer?: number;
}

/** The panes a drag lifts (faint, kept in place), and the ones making room after it. */
export interface SlideMotion {
  lifted: readonly PaneId[] | null;
  sliding: ReadonlySet<string>;
}

/**
 * The classes a pane takes from such a drag: lifted while carried, making
 * room while it slides.
 */
export function slideClasses(id: PaneId, motion: SlideMotion): string[] {
  const classes: string[] = [];
  if (motion.lifted?.includes(id)) classes.push('pane-lifted');
  if (motion.sliding.has(id)) classes.push('pane-making-room');
  return classes;
}

/**
 * The panes sliding to make room: in a box of the layout's own before and
 * after the change, on a different row now, after a drag released on a
 * place, and not carried by it (kept until the layout it asked for comes).
 */
export function useLayoutSlide(
  containerRef: RefObject<HTMLElement | null>,
  panes: readonly TmuxPane[],
  enabled: boolean,
  bump: () => void,
): SlideMotion {
  const lifted = useAppSelector(selectLifted);
  const toPlace = useAppSelector(selectLayoutDrop) !== null;
  const rows = useRef(new Map<PaneId, number>());
  const carried = useRef<readonly PaneId[]>([]);
  const sliding = useRef(new Map<string, Slide>());
  if (lifted) carried.current = toPlace ? lifted : [];

  // Render phase, idempotent: only adds, keyed by pane.
  const now = new Map<PaneId, number>();
  let moved = false;
  for (const p of panes) {
    const row = p.look?.box?.y;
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
