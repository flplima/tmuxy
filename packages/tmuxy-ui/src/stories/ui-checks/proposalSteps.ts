/**
 * The steps of each proposed pane motion, and of the same motion as the app
 * makes it today, over the same scene: the pair a proposal's two demos play
 * (`motionsProposed.tsx`). Today's steps use the app's references
 * (`motionReference.ts`, `paneReferences.ts`); the proposed ones use
 * `motionProposals.ts` only.
 */

import type { Timeline } from 'animejs';
import type { Frame } from './motionCompare';
import { part } from './demoParts';
import { move, type Step } from './motionEntry';
import type { SceneStates } from './MotionDemo';
import {
  AT_ONCE,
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
  splitReference,
  zoomInReference,
  zoomOutReference,
} from './paneReferences';
import {
  CLOSE_FADE_OUT,
  CLOSE_FOLD,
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

const SPLIT = (s: SceneStates) => {
  const m = s.sides('one', 'side-by-side');
  const source = m.before('%0')!;
  const end = m.after('new');
  // The split side's edge: where the source ends today, and the new pane will.
  const edge = { ...end, left: source.left + source.width, width: 0 };
  return { m, source, end, edge };
};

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
    play: (s, tl, at) => {
      const { m, source, end, edge } = SPLIT(s);
      move(tl, m.el('%0'), boxMoves(source, m.after('%0')), SPLIT_GROW, at);
      move(tl, m.el('new'), boxMoves(edge, end), SPLIT_GROW, at);
      move(tl, m.el('new'), { opacity: { from: 0, to: 1 } }, SPLIT_FADE_IN, at);
    },
  },
  {
    label: 'close',
    timing: CLOSE_FOLD,
    note: `the closed pane folds to its outer edge and fades out over ${said(CLOSE_FADE_OUT)}`,
    play: (s, tl, at) => {
      const { m, source, end, edge } = SPLIT(s);
      move(tl, m.el('%0'), boxMoves(m.after('%0'), source), CLOSE_FOLD, at);
      move(tl, m.el('new'), boxMoves(end, edge), CLOSE_FOLD, at);
      move(tl, m.el('new'), { opacity: { from: 1, to: 0 } }, CLOSE_FADE_OUT, at);
    },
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

export const ZOOM_PROPOSED: SceneStep[] = [
  {
    label: 'zoom in',
    timing: ZOOM_GROW,
    note: `the other pane fades and shrinks to ${ZOOM_OTHERS_SCALE} in place over ${said(ZOOM_OTHERS_OUT)}`,
    play: (s, tl, at) => {
      const m = s.sides('two', 'zoomed');
      move(tl, m.el('%1'), boxMoves(m.before('%1')!, m.after('%1')), ZOOM_GROW, at);
      move(tl, m.el('%0'), fadeInPlace(1, 0), ZOOM_OTHERS_OUT, at);
    },
  },
  {
    label: 'zoom out',
    timing: ZOOM_GROW,
    note: `the other pane comes back in place from ${ZOOM_OTHERS_IN_DELAY}ms, over ${said(ZOOM_OTHERS_IN)}`,
    play: (s, tl, at) => {
      const m = s.sides('zoomed', 'two');
      move(tl, m.el('%1'), boxMoves(m.before('%1')!, m.after('%1')), ZOOM_GROW, at);
      move(tl, m.el('%0'), fadeInPlace(0, 1), ZOOM_OTHERS_IN, at + ZOOM_OTHERS_IN_DELAY);
    },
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

export const FLOAT_NOW: PieceStep[] = [
  {
    label: 'open',
    timing: FLOAT_APPEAR,
    play: (s, tl, at) => unfold(tl, part(s, 'float'), FLOAT_APPEAR, at),
  },
  {
    label: 'close',
    timing: AT_ONCE,
    note: 'it is unmounted, with no leaving animation',
    play: (s, tl, at) => tl.set(part(s, 'float'), FLOAT_HIDDEN, at),
  },
];

const floatShown = (shown: boolean) => ({
  opacity: shown ? { from: 0, to: 1 } : { from: 1, to: 0 },
  scale: shown ? { from: FLOAT_SCALE, to: 1 } : { from: 1, to: FLOAT_SCALE },
});

export const FLOAT_PROPOSED: PieceStep[] = [
  {
    label: 'open',
    timing: FLOAT_OPEN,
    play: (s, tl, at) => move(tl, part(s, 'float'), floatShown(true), FLOAT_OPEN, at),
  },
  {
    label: 'close',
    timing: FLOAT_CLOSE,
    play: (s, tl, at) => move(tl, part(s, 'float'), floatShown(false), FLOAT_CLOSE, at),
  },
];

/* Focus: today the outline and header snap and the text fades; then all three fade. */

const SHOW = { opacity: { from: 0, to: 1 } };
const HIDE = { opacity: { from: 1, to: 0 } };

/** The focus moving to `to` from the other pane; the outline and header at once when `cue` is null. */
function focusTo(s: HTMLElement, tl: Timeline, at: number, to: 'a' | 'b', cue: Timing | null) {
  const from = to === 'a' ? 'b' : 'a';
  const text = cue ?? TRANSITION_ACTIVE;
  move(tl, part(s, `${to}-text`), FOCUS_IN, text, at);
  move(tl, part(s, `${from}-text`), FOCUS_OUT, text, at);
  for (const [pane, moves] of [
    [to, SHOW],
    [from, HIDE],
  ] as const) {
    for (const piece of [`${pane}-ring`, `${pane}-head-on`]) {
      if (cue) move(tl, part(s, piece), moves, cue, at);
      else tl.set(part(s, piece), { opacity: moves.opacity.to }, at);
    }
  }
}

const focusSteps = (cue: Timing | null): PieceStep[] =>
  (['a', 'b'] as const).map((to, i) => ({
    label: i === 0 ? 'focus left' : 'focus back',
    timing: cue ?? TRANSITION_ACTIVE,
    ...(cue ? {} : { note: 'the text fades; the outline and the header switch at once' }),
    play: (s, tl, at) => focusTo(s, tl, at, to, cue),
  }));

export const FOCUS_NOW = focusSteps(null);
export const FOCUS_PROPOSED = focusSteps(FOCUS_CUE);
