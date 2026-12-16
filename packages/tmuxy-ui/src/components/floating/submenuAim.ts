/**
 * A pointer on its way to an open submenu. The straight line there crosses
 * the entries below or above the one that opened it, and each would take the
 * submenu away. While the pointer moves inside the triangle between where it
 * was and the submenu's near edge, those entries wait: one is taken only when
 * the pointer leaves the triangle or comes to rest on it.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How long the pointer may stand still on an entry before it is meant. */
export const REST_MS = 300;
/** How many moves back the triangle starts: one alone is too short to point anywhere. */
const TRAIL = 4;

/**
 * Whether going from `from` to `to` stays inside the triangle from `from` to
 * the two corners of `box`'s edge that faces it.
 */
export function headsFor(from: Point, to: Point, box: Box): boolean {
  const side = (box.left + box.right) / 2 >= from.x ? 1 : -1;
  const edge = side === 1 ? box.left : box.right;
  const gone = side * (to.x - from.x);
  if (gone <= 0) return false;
  const distance = side * (edge - from.x);
  const share = distance <= gone ? 1 : gone / distance;
  return (
    to.y >= from.y + (box.top - from.y) * share && to.y <= from.y + (box.bottom - from.y) * share
  );
}

export interface SubmenuAim {
  /** The pointer came onto an entry of the panel: `take` it now, or once it is meant. */
  enter: (event: React.PointerEvent, take: () => void) => void;
  move: (event: React.PointerEvent) => void;
  /** Forget the entry waiting, and where the pointer was. */
  cancel: () => void;
}

/**
 * Holds one panel's entries back while the pointer heads for `submenu`. The
 * panel says so with `data-aiming`, which keeps the entries crossed unlit.
 */
export function useSubmenuAim(
  panel: React.RefObject<HTMLElement | null>,
  submenu: () => HTMLElement | null,
): SubmenuAim {
  const trail = useRef<Point[]>([]);
  const waiting = useRef<{ take: () => void; timer: number } | null>(null);
  const submenuRef = useRef(submenu);
  submenuRef.current = submenu;

  const wait = useCallback(
    (take: (() => void) | null) => {
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = take && {
        take,
        timer: window.setTimeout(() => {
          wait(null);
          trail.current = [];
          take();
        }, REST_MS),
      };
      panel.current?.toggleAttribute('data-aiming', take !== null);
    },
    [panel],
  );

  const cancel = useCallback(() => {
    wait(null);
    trail.current = [];
  }, [wait]);

  useEffect(() => cancel, [cancel]);

  return useMemo(() => {
    const aims = (to: Point) => {
      const from = trail.current[0];
      const box = from && submenuRef.current()?.getBoundingClientRect();
      return box ? headsFor(from, to, box) : false;
    };
    return {
      enter: (event, take) => {
        if (aims({ x: event.clientX, y: event.clientY })) {
          wait(take);
          return;
        }
        wait(null);
        take();
      },
      move: (event) => {
        // React sends a submenu's events up to the panel that opened it, though
        // it is drawn elsewhere: the pointer has arrived.
        if (!panel.current?.contains(event.target as Node)) {
          cancel();
          return;
        }
        const at = { x: event.clientX, y: event.clientY };
        const held = waiting.current;
        if (held && aims(at)) wait(held.take);
        else if (held) {
          wait(null);
          held.take();
        }
        trail.current = [...trail.current, at].slice(-TRAIL);
      },
      cancel,
    };
  }, [panel, wait, cancel]);
}
