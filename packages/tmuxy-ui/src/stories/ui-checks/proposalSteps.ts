/**
 * The steps of each proposed motion, and of the same motion as the app
 * makes it today, over the same scene: the pair a proposal's two demos play
 * (`motionsProposed.tsx`). Today's steps use the app's references
 * (`motionReference.ts`, `paneReferences.ts`); the proposed ones use
 * `motionProposals.ts` only. The proposed motions are also written here as
 * references over a mock's sides, for every mock that plays them: the `Every
 * motion` demos and the loops beside the app in `UI checks/Motion`.
 */

import type { Timeline } from 'animejs';
import type { Frame } from './motionCompare';
import { find } from './mockStages';
import { move, type Step } from './motionEntry';
import type { SceneStates } from './MotionDemo';
import {
  AT_ONCE,
  COPY_FLASH,
  FLOAT_APPEAR,
  FLOAT_HIDDEN,
  FOCUS_IN,
  FOCUS_OUT,
  PANE_ENTER,
  PANE_ZOOM,
  TRANSITION_ACTIVE,
  unfold,
  type Timing,
} from './motionReference';
import {
  closeAfterSplit,
  settle,
  splitReference,
  zoomInReference,
  zoomOutReference,
  type MockSides,
  type PaneReference,
} from './paneReferences';
import { part } from './demoParts';
import {
  CLOSE_FADE_OUT,
  CLOSE_FOLD,
  COPY_FLASH_ONCE,
  FLOAT_CLOSE,
  FLOAT_OPEN,
  FLOAT_SCALE,
  FOCUS_CUE,
  SPLIT_FADE_IN,
  SPLIT_GROW,
  SWAP_GLIDE,
  ZOOM_GROW,
  ZOOM_OTHERS_IN,
  ZOOM_OTHERS_IN_DELAY,
  ZOOM_OTHERS_OUT,
  ZOOM_OTHERS_SCALE,
} from './motionProposals';

type SceneStep = Step<SceneStates>;
type PieceStep = Step<HTMLElement>;

/** A timing as the page says it: "90ms, ease-out". */
export const said = (t: Timing) => `${t.duration}ms, ${t.easing}`;

const BOX = ['left', 'top', 'width', 'height'] as const;

/** A pane's box from `from` to `to`, its opacity left alone. */
const boxMoves = (from: Frame, to: Frame) =>
  Object.fromEntries(BOX.map((k) => [k, { from: from[k], to: to[k] }]));

/** A pane's box, put there at once. */
const placeAt = (tl: Timeline, el: HTMLElement, f: Frame, at: number) =>
  tl.set(el, Object.fromEntries(BOX.map((k) => [k, `${f[k]}px`])), at);

/* Split and close: today, and opening from the split side's edge. */

/** The split's boxes, over its sides (one pane, then two). */
const splitBoxes = (m: MockSides) => {
  const source = m.before('%0')!;
  const end = m.after('new');
  // The split side's edge: where the source ends today, and the new pane will.
  const edge = { ...end, left: source.left + source.width, width: 0 };
  return { source, end, edge };
};

/** A split, proposed: the new pane opens out of the split side's edge and fades in; the source makes room. */
export const splitProposed: PaneReference = (m, tl, at = 0) => {
  const { source, end, edge } = splitBoxes(m);
  move(tl, m.el('%0'), boxMoves(source, m.after('%0')), SPLIT_GROW, at);
  move(tl, m.el('new'), boxMoves(edge, end), SPLIT_GROW, at);
  move(tl, m.el('new'), { opacity: { from: 0, to: 1 } }, SPLIT_FADE_IN, at);
};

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

export const SPLIT_NOW: SceneStep[] = [
  {
    label: 'split',
    timing: PANE_ENTER,
    play: (s, tl, at) => splitReference(s.sides('one', 'side-by-side'), tl, at),
  },
  {
    label: 'close',
    timing: PANE_ENTER,
    note: 'the closed pane goes at once; the one left grows',
    play: (s, tl, at) => closeAfterSplit(s.sides('one', 'side-by-side'), tl, at),
  },
];

export const SPLIT_PROPOSED: SceneStep[] = [
  {
    label: 'split',
    timing: SPLIT_GROW,
    note: `the new pane fades in over ${said(SPLIT_FADE_IN)}`,
    play: (s, tl, at) => splitProposed(SPLIT_SIDES(s), tl, at),
  },
  {
    label: 'close',
    timing: CLOSE_FOLD,
    note: `the closed pane folds to its outer edge and fades out over ${said(CLOSE_FADE_OUT)}`,
    play: (s, tl, at) => closeAfterSplitProposed(SPLIT_SIDES(s), tl, at),
  },
];

/* Zoom: today's fold into the grid's centre, and a fade in place. */

export const ZOOM_NOW: SceneStep[] = [
  {
    label: 'zoom in',
    timing: PANE_ZOOM,
    play: (s, tl, at) => zoomInReference(s.sides('two', 'zoomed'), tl, at),
  },
  {
    label: 'zoom out',
    timing: PANE_ZOOM,
    play: (s, tl, at) => zoomOutReference(s.sides('zoomed', 'two'), tl, at),
  },
];

const fadeInPlace = (from: number, to: number) => ({
  opacity: { from, to },
  scale: { from: from ? 1 : ZOOM_OTHERS_SCALE, to: to ? 1 : ZOOM_OTHERS_SCALE },
});

/** A zoom, proposed: the zoomed pane grows as today; the other fades and settles where it is. */
export const zoomInProposed: PaneReference = (m, tl, at = 0) => {
  move(tl, m.el('%1'), boxMoves(m.before('%1')!, m.after('%1')), ZOOM_GROW, at);
  move(tl, m.el('%0'), fadeInPlace(1, 0), ZOOM_OTHERS_OUT, at);
};

/** The zoom undone, proposed: the other pane comes back where it was, once the zoomed one gives room. */
export const zoomOutProposed: PaneReference = (m, tl, at = 0) => {
  move(tl, m.el('%1'), boxMoves(m.before('%1')!, m.after('%1')), ZOOM_GROW, at);
  move(tl, m.el('%0'), fadeInPlace(0, 1), ZOOM_OTHERS_IN, at + ZOOM_OTHERS_IN_DELAY);
};

export const ZOOM_PROPOSED: SceneStep[] = [
  {
    label: 'zoom in',
    timing: ZOOM_GROW,
    note: `the other pane fades and shrinks to ${ZOOM_OTHERS_SCALE} in place over ${said(ZOOM_OTHERS_OUT)}`,
    play: (s, tl, at) => zoomInProposed(s.sides('two', 'zoomed'), tl, at),
  },
  {
    label: 'zoom out',
    timing: ZOOM_GROW,
    note: `the other pane comes back in place from ${ZOOM_OTHERS_IN_DELAY}ms, over ${said(ZOOM_OTHERS_IN)}`,
    play: (s, tl, at) => zoomOutProposed(s.sides('zoomed', 'two'), tl, at),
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

/* Float: today's unfolding and closing at once, and an even scale both ways. */

const floatOf = (s: HTMLElement) => find(s, '[data-float-id]');

export const FLOAT_NOW: PieceStep[] = [
  {
    label: 'open',
    timing: FLOAT_APPEAR,
    play: (s, tl, at) => unfold(tl, floatOf(s), FLOAT_APPEAR, at),
  },
  {
    label: 'close',
    timing: AT_ONCE,
    note: 'it is unmounted, with no leaving animation',
    play: (s, tl, at) => tl.set(floatOf(s), FLOAT_HIDDEN, at),
  },
];

const floatShown = (shown: boolean) => ({
  opacity: shown ? { from: 0, to: 1 } : { from: 1, to: 0 },
  scale: shown ? { from: FLOAT_SCALE, to: 1 } : { from: 1, to: FLOAT_SCALE },
});

/** A float opening, proposed: a fade from a whole scale a little short of its size. */
export const floatOpen = (tl: Timeline, el: HTMLElement, at = 0) =>
  move(tl, el, floatShown(true), FLOAT_OPEN, at);

/** A float closing, proposed: the same fade and scale back, shorter, speeding up. */
export const floatClose = (tl: Timeline, el: HTMLElement, at = 0) =>
  move(tl, el, floatShown(false), FLOAT_CLOSE, at);

export const FLOAT_PROPOSED: PieceStep[] = [
  { label: 'open', timing: FLOAT_OPEN, play: (s, tl, at) => floatOpen(tl, floatOf(s), at) },
  { label: 'close', timing: FLOAT_CLOSE, play: (s, tl, at) => floatClose(tl, floatOf(s), at) },
];

/*
 * Focus, over the mock and a layer of it with the focus on the left pane:
 * showing the layer moves the outline, the header and the cursor; today it
 * is shown at once and the text fades, proposed it fades in with the text.
 * Both layers' text fades alike, so whichever is shown is right.
 */

const FOCUS_LAYER = '[data-part="layer-1"]';
const SHOW = { opacity: { from: 0, to: 1 } };
const HIDE = { opacity: { from: 1, to: 0 } };
const texts = (s: HTMLElement, pane: string) => [
  ...s.querySelectorAll<HTMLElement>(`[data-pane-id="${pane}"] .uim-text`),
];

/** The focus moving to the left pane (`left`) or back to the right one; the outline and header at once when `cue` is null. */
function focusTo(s: HTMLElement, tl: Timeline, at: number, left: boolean, cue: Timing | null) {
  const text = cue ?? TRANSITION_ACTIVE;
  const [to, from] = left ? ['%0', '%1'] : ['%1', '%0'];
  for (const el of texts(s, to)) move(tl, el, FOCUS_IN, text, at);
  for (const el of texts(s, from)) move(tl, el, FOCUS_OUT, text, at);
  const layer = s.querySelector<HTMLElement>(FOCUS_LAYER)!;
  const shown = left ? SHOW : HIDE;
  if (cue) move(tl, layer, shown, cue, at);
  else tl.set(layer, { opacity: shown.opacity.to }, at);
}

const focusSteps = (cue: Timing | null): PieceStep[] =>
  [true, false].map((left) => ({
    label: left ? 'focus left' : 'focus back',
    timing: cue ?? TRANSITION_ACTIVE,
    ...(cue ? {} : { note: 'the text fades; the outline and the header switch at once' }),
    play: (s, tl, at) => focusTo(s, tl, at, left, cue),
  }));

export const FOCUS_NOW = focusSteps(null);
export const FOCUS_PROPOSED = focusSteps(FOCUS_CUE);

/*
 * The copy flash, over a wash laid on the copied text (`data-part="wash"`):
 * today two blinks, the keyframes' four quarters; proposed one flash, on at
 * once and off before the clock ends. Each ends where it began, washed out.
 */

const wash = (s: HTMLElement) => part(s, 'wash');

export const COPY_NOW: PieceStep[] = [
  {
    label: 'flash',
    timing: COPY_FLASH,
    note: 'two blinks, one in each half',
    play: (s, tl, t) => {
      const quarter = { ...COPY_FLASH, duration: COPY_FLASH.duration / 4 };
      [0, 1, 0, 1].forEach((from, i) =>
        move(tl, wash(s), { opacity: { from, to: 1 - from } }, quarter, t + i * quarter.duration),
      );
    },
  },
];

export const COPY_PROPOSED: PieceStep[] = [
  {
    label: 'flash',
    timing: COPY_FLASH_ONCE,
    note: 'one blink',
    play: (s, tl, t) => {
      tl.set(wash(s), { opacity: 1 }, t);
      move(tl, wash(s), { opacity: { from: 1, to: 0 } }, COPY_FLASH_ONCE, t);
    },
  },
];
