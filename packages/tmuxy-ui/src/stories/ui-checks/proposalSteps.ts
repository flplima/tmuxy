/**
 * The steps of each proposed motion, and of the same motion as the app
 * makes it today, over the same scene: the pair a proposal's two demos play
 * (`motionsProposed.tsx`). Today's steps use the app's references
 * (`motionReference.ts`, `paneReferences.ts`); the proposed ones use
 * `motionSpecs.ts` only. The proposed motions are also written here as
 * references over a mock's sides, for every mock that plays them: the `Every
 * motion` demos and the loops beside the app in `UI checks/Motion`.
 */

import type { Timeline } from 'animejs';
import type { Frame } from './motionCompare';
import { move, type Step } from './motionEntry';
import type { SceneStates } from './MotionDemo';
import { AT_ONCE, PANE_ENTER, PANE_FADE_IN, type Timing } from './motionReference';
import {
  boxMoves,
  closeAfterSplit,
  settle,
  splitBoxes,
  splitReference,
  type PaneReference,
} from './paneReferences';
import { CLOSE_FADE_OUT, CLOSE_FOLD, SWAP_GLIDE } from './motionSpecs';

type SceneStep = Step<SceneStates>;

/** A timing as the page says it: "90ms, ease-out". */
export const said = (t: Timing) => `${t.duration}ms, ${t.easing}`;

const BOX = ['left', 'top', 'width', 'height'] as const;

/** A pane's box, put there at once. */
const placeAt = (tl: Timeline, el: HTMLElement, f: Frame, at: number) =>
  tl.set(el, Object.fromEntries(BOX.map((k) => [k, `${f[k]}px`])), at);

/* Split and close: the split as the app makes it, and the close today and folding to its edge. */

/** The split run back, proposed, over the split's sides: the new pane folds to its outer edge and fades out. */
export const closeAfterSplitProposed: PaneReference = (m, tl, at = 0) => {
  const { source, end, edge } = splitBoxes(m);
  move(tl, m.el('%0'), boxMoves(m.after('%0'), source), CLOSE_FOLD, at);
  move(tl, m.el('new'), boxMoves(end, edge), CLOSE_FOLD, at);
  move(tl, m.el('new'), { opacity: { from: 1, to: 0 } }, CLOSE_FADE_OUT, at);
};

/** A close, proposed, over a mock of the pane left only: it takes the room on the close's clock. */
export const closeProposed: PaneReference = settle(['%0'], CLOSE_FOLD);

const SPLIT_SIDES = (s: SceneStates) => s.sides('one', 'side-by-side');

/** The split, as the app makes it: the step both sides of the close's pair start with. */
const SPLIT_STEP: SceneStep = {
  label: 'split',
  timing: PANE_ENTER,
  note: `the new pane opens out of the split side's edge and fades in over ${said(PANE_FADE_IN)}`,
  play: (s, tl, at) => splitReference(SPLIT_SIDES(s), tl, at),
};

export const SPLIT_NOW: SceneStep[] = [
  SPLIT_STEP,
  {
    label: 'close',
    timing: PANE_ENTER,
    note: 'the closed pane goes at once; the one left grows',
    play: (s, tl, at) => closeAfterSplit(SPLIT_SIDES(s), tl, at),
  },
];

export const SPLIT_PROPOSED: SceneStep[] = [
  SPLIT_STEP,
  {
    label: 'close',
    timing: CLOSE_FOLD,
    note: `the closed pane folds to its outer edge and fades out over ${said(CLOSE_FADE_OUT)}`,
    play: (s, tl, at) => closeAfterSplitProposed(SPLIT_SIDES(s), tl, at),
  },
];

/* Swap: today at once, and a glide. */

const swapStep = (label: string, way: [string, string], timing: Timing): SceneStep => ({
  label,
  timing,
  ...(timing === AT_ONCE ? { note: 'the boxes trade places at once' } : {}),
  play: (s, tl, at) => {
    const m = s.sides(...way);
    for (const id of ['%0', '%1']) {
      if (timing === AT_ONCE) placeAt(tl, m.el(id), m.after(id), at);
      else move(tl, m.el(id), boxMoves(m.before(id)!, m.after(id)), timing, at);
    }
  },
});

export const SWAP_NOW: SceneStep[] = [
  swapStep('swap', ['two', 'swapped'], AT_ONCE),
  swapStep('swap back', ['swapped', 'two'], AT_ONCE),
];

export const SWAP_PROPOSED: SceneStep[] = [
  swapStep('swap', ['two', 'swapped'], SWAP_GLIDE),
  swapStep('swap back', ['swapped', 'two'], SWAP_GLIDE),
];
