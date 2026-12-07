/**
 * How the UI should move, written down: one anime.js timeline per motion,
 * over the mock's elements, from the box each starts at to the box it ends
 * at. The durations and easings are the app's stated ones, copied here on
 * purpose rather than read from the page: a token that drifts from what the
 * design asked for is what these checks exist to catch.
 */

import { createTimeline, cubicBezier, type Timeline } from 'animejs';
import type { Frame } from './motionCompare';

export interface Timing {
  duration: number;
  ease: ReturnType<typeof cubicBezier>;
}

/** The design's one curve for panes: quick off the mark, a long soft landing. */
const PANE_CURVE = cubicBezier(0.2, 0.8, 0.2, 1);

/**
 * `--transition-pane-enter` (styles.css, PaneLayoutMorph.ts): a split's new
 * pane growing out of the one it split from, and every pane that makes room
 * for it or takes a closed pane's room, on the one clock.
 */
export const PANE_ENTER: Timing = { duration: 180, ease: PANE_CURVE };

/** `--transition-pane-size`: a resize, a stack opening the row the focus moved to. */
export const PANE_SIZE: Timing = { duration: 150, ease: PANE_CURVE };

/** `--transition-pane-zoom`: a pane zooming to fill the grid, and back. */
export const PANE_ZOOM: Timing = { duration: 160, ease: PANE_CURVE };

/** `float-appear` (FloatPane.css): CSS `ease-out`, a float unfolding from 85% of its height. */
export const FLOAT_APPEAR: Timing = { duration: 200, ease: cubicBezier(0, 0, 0.58, 1) };

const px = (v: number) => `${v}px`;

/**
 * One element gliding from `from` to `to`. Boxes are in the coordinates of
 * the element's positioned parent, as the mock places them.
 */
export function glide(tl: Timeline, el: HTMLElement, from: Frame, to: Frame, timing: Timing) {
  tl.add(
    el,
    {
      left: { from: px(from.left), to: px(to.left) },
      top: { from: px(from.top), to: px(to.top) },
      width: { from: px(from.width), to: px(to.width) },
      height: { from: px(from.height), to: px(to.height) },
      opacity: { from: from.opacity, to: to.opacity },
      duration: timing.duration,
      ease: timing.ease,
    },
    0,
  );
}

/** The float's unfolding: its opacity and vertical scale, about its centre. */
export function unfold(tl: Timeline, el: HTMLElement, timing: Timing) {
  tl.add(
    el,
    {
      opacity: { from: 0, to: 1 },
      scaleY: { from: 0.85, to: 1 },
      duration: timing.duration,
      ease: timing.ease,
    },
    0,
  );
}

/** A timeline the check drives: it plays once for the eye, then is seeked. */
export const referenceTimeline = (): Timeline => createTimeline({ autoplay: false });
