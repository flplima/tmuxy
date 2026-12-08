/**
 * The pane motions as references, built once for both the motion checks
 * (`UiChecksMotion.stories.tsx`, which seek them from time zero) and the
 * `Every motion` demos (which play them in a cycle, each from its own `at`).
 * A pane's boxes are the mock's, before and after the recorded change.
 */

import type { Timeline } from 'animejs';
import type { Frame } from './motionCompare';
import { PANE_ENTER, PANE_ZOOM, centreOf, glide, zoomFold, type Timing } from './motionReference';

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

/** A split: the new pane grows out of the one it split from, from nothing; that one makes room. */
export const splitReference: PaneReference = (m, tl, at = 0) => {
  settle(['%0'], PANE_ENTER)(m, tl, at);
  glide(tl, m.el('new'), { ...m.before('%0')!, opacity: 0 }, m.after('new'), PANE_ENTER, at);
};

/** A close: the closed pane is gone at once; the one left takes its room. */
export const closeReference: PaneReference = settle(['%0'], PANE_ENTER);

/**
 * The split run back: the close, over the split's own panes. The new pane
 * goes at once, back to where the split grew it from, so the pass ends as it began.
 */
export const closeAfterSplit: PaneReference = (m, tl, at = 0) => {
  closeReference(reversed(m), tl, at);
  tl.set(m.el('new'), goneAt(m.before('%0')!), at);
};

/** A box as the values `tl.set` writes, gone (opacity 0). */
const goneAt = (f: Frame) => ({
  left: `${f.left}px`,
  top: `${f.top}px`,
  width: `${f.width}px`,
  height: `${f.height}px`,
  opacity: 0,
});

/** A zoom: the zoomed pane grows to fill the grid; the other folds into the grid's centre. */
export const zoomInReference: PaneReference = (m, tl, at = 0) => {
  settle(['%1'], PANE_ZOOM)(m, tl, at);
  zoomFold(tl, m.el('%0'), m.before('%0')!, centreOf(m.after('%1')), PANE_ZOOM, 'in', at);
};

/** The zoom undone: the zoomed pane shrinks back; the other unfolds out of the grid's centre. */
export const zoomOutReference: PaneReference = (m, tl, at = 0) => {
  settle(['%1'], PANE_ZOOM)(m, tl, at);
  zoomFold(tl, m.el('%0'), m.after('%0'), centreOf(m.before('%1')!), PANE_ZOOM, 'out', at);
};
