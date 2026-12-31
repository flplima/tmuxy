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
  PANE_LEAVE,
  PANE_LEAVE_FADE,
  PANE_REFOLD,
  PANE_ZOOM,
  glide,
  zoomFade,
  type Timing,
} from './motionReference';
import { stackInset } from '../../domain/stackFold';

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

/**
 * A close, over the split's own panes run back: the new pane (the closed
 * one, a still copy in the app) folds to the split side's edge it opened
 * from and fades out before it is a sliver, while the pane left takes its
 * room on the fold's clock.
 */
export const closeAfterSplit: PaneReference = (m, tl, at = 0) => {
  const { source, end, edge } = splitBoxes(m);
  move(tl, m.el('%0'), boxMoves(m.after('%0'), source), PANE_LEAVE, at);
  move(tl, m.el('new'), boxMoves(end, edge), PANE_LEAVE, at);
  move(tl, m.el('new'), { opacity: { from: 1, to: 0 } }, PANE_LEAVE_FADE, at);
};

/**
 * The focus moved in a stack of two: each pane's box is where it ends from
 * the start, both as tall as the open one until the turn is over. Each glides
 * into it from where it was: the one that opens as wide as its card, the one
 * the focus left as wide as the open pane, then cut to what shows of it once
 * it is there.
 */
export const refoldReference =
  (ids: string[]): PaneReference =>
  (m, tl, at = 0) => {
    const height = Math.max(...ids.map((id) => m.after(id).height));
    const inset = stackInset(1);
    for (const id of ids) {
      const end = m.after(id);
      const whole = { ...end, height };
      const opens = end.height === height;
      const card = end.width - 2 * inset;
      // A card's box is wider than the card: at the start it is past the open pane's sides.
      const width = opens ? card : end.width ** 2 / card;
      const left = end.left + (end.width - width) / 2;
      const from = { ...whole, left, width, top: m.before(id)!.top };
      move(tl, m.el(id), boxMoves(from, whole), PANE_REFOLD, at);
      if (!opens) {
        const cut = { duration: 1, ease: 'linear' };
        tl.add(m.el(id), { height: [height, end.height], ...cut }, at + PANE_REFOLD.duration - 1);
      }
    }
  };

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
