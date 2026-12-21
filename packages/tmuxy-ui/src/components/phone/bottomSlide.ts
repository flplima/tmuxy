/**
 * The slide between the phone's bottom views (PhoneBottomView.tsx), laid out
 * left to right in the order of the area `phone.bottom`. The commit rule, the
 * settle time and the curve are the tab slide's own
 * (machines/gestures/gestures.ts), so the two gestures feel like one.
 */

import { swipeCommits, swipeSettleMs } from '../../machines/gestures/gestures';

/** A view's item id. */
type ViewId = string;

/** The side a neighbour is drawn on: where the finger pulls from. */
export type NeighborSide = 'left' | 'right';

export const EDGE_RESISTANCE = 1 / 3;

export interface BottomSlideRelease {
  /** Where the track settles, px from rest: a view's width to the side, or 0. */
  target: number;
  /** The view in front once it has settled, when it is another. */
  next: ViewId | null;
  /** How long the settle takes, ms. */
  settleMs: number;
}

export function neighborSide(dx: number): NeighborSide | null {
  if (dx === 0) return null;
  return dx > 0 ? 'left' : 'right';
}

export function neighborView(
  views: readonly ViewId[],
  view: ViewId,
  side: NeighborSide,
): ViewId | null {
  const here = views.indexOf(view);
  if (here < 0) return null;
  return views[here + (side === 'left' ? -1 : 1)] ?? null;
}

/** How far the track moves for a finger `dx` from where it landed. */
export function trackOffset(views: readonly ViewId[], view: ViewId, dx: number): number {
  const side = neighborSide(dx);
  if (!side || neighborView(views, view, side)) return dx;
  return dx * EDGE_RESISTANCE;
}

export function releaseBottomSlide(
  views: readonly ViewId[],
  view: ViewId,
  dx: number,
  speed: number,
  width: number,
): BottomSlideRelease {
  const side = neighborSide(dx);
  const next = side ? neighborView(views, view, side) : null;
  const moved = trackOffset(views, view, dx);
  const flips = next !== null && swipeCommits(dx, speed, width);
  const target = flips ? Math.sign(dx) * width : 0;
  return { target, next: flips ? next : null, settleMs: swipeSettleMs(target - moved, speed) };
}

/**
 * A touch gesture's follow-up events fire only on its original `touchstart`
 * target; if that node is unmounted mid-swipe (e.g. a dock terminal row
 * shrinking after the keyboard hides), `touchmove`/`touchend` stop bubbling to
 * `.phone-bottom`. Listening directly on the target while disconnected keeps
 * the slide tracking and settling instead of sticking in `tracking`.
 */
export function watchDetachedTouch(
  target: EventTarget | null,
  onMove: (e: TouchEvent) => void,
  onEnd: (e: TouchEvent) => void,
): () => void {
  if (!(target instanceof Node)) return () => {};
  const move = (e: Event) => {
    if (!target.isConnected) onMove(e as TouchEvent);
  };
  const end = (e: Event) => {
    if (!target.isConnected) onEnd(e as TouchEvent);
  };
  target.addEventListener('touchmove', move, { passive: true });
  target.addEventListener('touchend', end);
  target.addEventListener('touchcancel', end);
  return () => {
    target.removeEventListener('touchmove', move);
    target.removeEventListener('touchend', end);
    target.removeEventListener('touchcancel', end);
  };
}
