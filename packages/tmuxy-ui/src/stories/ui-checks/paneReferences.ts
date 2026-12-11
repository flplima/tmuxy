/**
 * The pane motions as references, built once for both the motion checks
 * (`UiChecksMotion.stories.tsx`, which seek them from time zero) and the
 * `Every motion` demos (which play them in a cycle, each from its own `at`).
 * A pane's boxes are the mock's, before and after the recorded change.
 */

import type { Timeline } from 'animejs';
import type { Frame } from './motionCompare';
import { move } from './motionEntry';
import {
  PANE_ENTER,
  PANE_FADE_IN,
  PANE_ZOOM,
  glide,
  zoomFade,
  type Timing,
} from './motionReference';

/** The mock's side of a motion: its elements, and where each starts and ends in its grid. */
export interface MockSides {
  el: (id: string) => HTMLElement;
  before: (id: string) => Frame | null;
  after: (id: string) => Frame;
}

/** Writes a pane motion into `tl`, `at` ms in. */
export type PaneReference = (m: MockSides, tl: Timeline, at?: number) => void;

/** The same panes, the change run the other way: what was after is before. */
export const reversed = (m: MockSides): MockSides => ({
  el: m.el,
  before: (id) => m.after(id),
  after: (id) => m.before(id)!,
});

/** Each pane glides from where it was to where it ends, on one clock. */
export const settle =
  (ids: string[], timing: Timing): PaneReference =>
  (m, tl, at = 0) => {
    for (const id of ids) glide(tl, m.el(id), m.before(id)!, m.after(id), timing, at);
  };

const BOX = ['left', 'top', 'width', 'height'] as const;

/** A pane's box from `from` to `to`, its opacity left alone. */
export const boxMoves = (from: Omit<Frame, 'opacity'>, to: Omit<Frame, 'opacity'>) =>
  Object.fromEntries(BOX.map((k) => [k, { from: from[k], to: to[k] }]));

/**
 * The split's boxes, over its sides (one pane, then two): the source before,
 * the new pane's end, and the split side's edge it opens from (where the
 * source ends before the split, and the new pane ends after it).
 */
export const splitBoxes = (m: MockSides) => {
  const source = m.before('%0')!;
  const end = m.after('new');
  const edge = { ...end, left: source.left + source.width, width: 0 };
  return { source, end, edge };
};

/**
 * A split: the new pane opens out of the split side's edge of the one it
 * split from and fades in over the first half of its growth; that one makes room.
 */
export const splitReference: PaneReference = (m, tl, at = 0) => {
  const { source, end, edge } = splitBoxes(m);
  move(tl, m.el('%0'), boxMoves(source, m.after('%0')), PANE_ENTER, at);
  move(tl, m.el('new'), boxMoves(edge, end), PANE_ENTER, at);
  move(tl, m.el('new'), { opacity: { from: 0, to: 1 } }, PANE_FADE_IN, at);
};

/** A close: the closed pane is gone at once; the one left takes its room. */
export const closeReference: PaneReference = settle(['%0'], PANE_ENTER);

/**
 * The split run back: the close, over the split's own panes. The new pane
 * goes at once, back to the edge the split opened it from, so the pass ends as it began.
 */
export const closeAfterSplit: PaneReference = (m, tl, at = 0) => {
  closeReference(reversed(m), tl, at);
  tl.set(m.el('new'), goneAt(splitBoxes(m).edge), at);
};

/** A box as the values `tl.set` writes, gone (opacity 0). */
const goneAt = (f: Frame) => ({
  left: `${f.left}px`,
  top: `${f.top}px`,
  width: `${f.width}px`,
  height: `${f.height}px`,
  opacity: 0,
});

/** A zoom: the zoomed pane grows to fill the grid; the other fades and settles where it is. */
export const zoomInReference: PaneReference = (m, tl, at = 0) => {
  settle(['%1'], PANE_ZOOM)(m, tl, at);
  zoomFade(tl, m.el('%0'), 'in', at);
};

/** The zoom undone: the zoomed pane shrinks back; the other comes back where it was, once it gives room. */
export const zoomOutReference: PaneReference = (m, tl, at = 0) => {
  settle(['%1'], PANE_ZOOM)(m, tl, at);
  zoomFade(tl, m.el('%0'), 'out', at);
};
