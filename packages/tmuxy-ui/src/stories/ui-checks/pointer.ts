/**
 * The hand in a demo whose motion a mouse or a finger drives: a pointer drawn
 * in the mock (an arrow, or the shape the app sets: `ew-resize` on a pane
 * divider, `col-resize` on a sidebar's, `grabbing` on a dragged tab), a ring
 * where it presses, and a Shift key cap beside it while Shift is held; on the
 * phone a touch dot. It moves on the demo's own timeline, along the path of
 * the action, and each pass ends where it began. Decoration only:
 * `aria-hidden`, and drawn over everything.
 *
 * Where the pointer is, is the tip of the arrow (the centre of the other
 * shapes), in the mock's own px: `spot` reads it off the element it points at.
 */

import { cubicBezier, type Timeline } from 'animejs';
import { part } from './demoParts';
import { boxFor, put } from './mockStages';
import { move } from './motionEntry';
import type { Timing } from './motionReference';

export type PointerShape = 'arrow' | 'ew-resize' | 'col-resize' | 'grabbing' | 'touch';

/** What drives a demo: a mouse (`mouse`), a finger (`touch`), or neither (keys, a command). */
export const handOf = (pointer?: PointerShape) =>
  pointer ? (pointer === 'touch' ? 'touch' : 'mouse') : undefined;

/** A place in the mock, in the pointer's parent's px. */
export interface Pt {
  x: number;
  y: number;
}

/** A point at `fx`, `fy` of `el`'s box (its centre by default), where the pointer would sit on it. */
export function spot(s: HTMLElement, el: Element, fx = 0.5, fy = 0.5): Pt {
  const b = boxFor(part(s, 'pointer'), el);
  return { x: b.left + b.width * fx, y: b.top + b.height * fy };
}

/** Puts the pointer at `p`, at once: where a pass starts. */
export const putPointer = (s: HTMLElement, p: Pt) =>
  put(part(s, 'pointer'), { left: p.x, top: p.y });

/** A hand's travel over `ms`: easing in and out of it, as a hand does. */
export const handPace = (ms: number): Timing => ({
  duration: ms,
  easing: 'ease-in-out',
  ease: cubicBezier(0.42, 0, 0.58, 1),
});

/** The pointer travelling from `a` to `b` over `ms`, from `at`. */
export const glide = (tl: Timeline, s: HTMLElement, a: Pt, b: Pt, ms: number, at: number) =>
  move(
    tl,
    part(s, 'pointer'),
    { left: { from: a.x, to: b.x }, top: { from: a.y, to: b.y } },
    handPace(ms),
    at,
  );

/** `p` moved by `dx`, `dy`. */
export const by = (p: Pt, dx: number, dy = 0): Pt => ({ x: p.x + dx, y: p.y + dy });

/** The pointer pressing (`on`) or letting go, at `at`. */
export const press = (tl: Timeline, s: HTMLElement, on: boolean, at: number) =>
  tl.set(part(s, 'press'), { opacity: on ? 1 : 0 }, at);

/** Shift held down (`on`) or let go, at `at`: its key cap beside the pointer. */
export const holdShift = (tl: Timeline, s: HTMLElement, on: boolean, at: number) =>
  tl.set(part(s, 'shift'), { opacity: on ? 1 : 0 }, at);

/** How long a demo's pointer takes to travel to what it acts on: the hand's pace, not the app's. */
export const REACH_MS = 450;

/** A click: pressed, and let go a moment later. */
export const CLICK_MS = 120;

/** A click at `at` (pressed for `CLICK_MS`). */
export function click(tl: Timeline, s: HTMLElement, at: number) {
  press(tl, s, true, at);
  press(tl, s, false, at + CLICK_MS);
}
