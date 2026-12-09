/**
 * The float minimize demo's steps (`motionsFloatQueue.tsx`), over the
 * desktop stage with the recorded float over its pane, and the pill the app
 * parks it as (`FloatQueue.tsx`): at the right end of the pane area's bottom
 * edge, hidden until a step shows it. A pass minimizes the float and brings
 * it back, so it ends where it began. The pointer rests on the pill's place,
 * goes to the float's minimize button and presses it, then comes back and
 * presses the pill. Today's steps play what the app does (the float gone at
 * once; back, it unfolds in place as when it opens); the proposed ones play
 * `motionProposals.ts`: the float shrinks into the pill and grows back out
 * of it.
 */

import type { Timeline } from 'animejs';
import { part } from './demoParts';
import { find } from './mockStages';
import { back, move, type Step } from './motionEntry';
import { AT_ONCE, FLOAT_APPEAR, FLOAT_HIDDEN, unfold, type Timing } from './motionReference';
import {
  FLOAT_MINIMIZE,
  FLOAT_PARK,
  FLOAT_RESTORE,
  FLOAT_RESTORE_FADE,
  PILL_CUE,
} from './motionProposals';
import { click, CLICK_MS, glide, putPointer, REACH_MS, spot, type Pt } from './pointer';

type PieceStep = Step<HTMLElement>;

const floatOf = (s: HTMLElement) => find(s, '[data-float-id]');

/** An element's box in its positioned parent, as laid out: a transform on it does not count. */
const laidOut = (el: HTMLElement) => ({
  x: el.offsetLeft + el.offsetWidth / 2,
  y: el.offsetTop + el.offsetHeight / 2,
  w: el.offsetWidth,
  h: el.offsetHeight,
});

/**
 * The transform that puts the float on the pill: moved centre to centre and
 * scaled to its box, each axis on its own. The float fades out before it is
 * that flat, so its text is never seen squashed.
 */
function ontoPill(s: HTMLElement) {
  const [f, p] = [laidOut(floatOf(s)), laidOut(part(s, 'pill'))];
  return {
    translateX: { from: 0, to: p.x - f.x },
    translateY: { from: 0, to: p.y - f.y },
    scaleX: { from: 1, to: p.w / f.w },
    scaleY: { from: 1, to: p.h / f.h },
  };
}

/** Where the pointer presses: the float's minimize button, and the pill. */
const buttonSpot = (s: HTMLElement): Pt => spot(s, find(floatOf(s), '.uim-minimize'));
const pillSpot = (s: HTMLElement): Pt => spot(s, part(s, 'pill-restore'));

/** The pointer goes from the pill to the minimize button (`toFloat`) or back, and clicks. */
const reach = (toFloat: boolean) => (s: HTMLElement, tl: Timeline, t: number, at: number) => {
  const [pill, button] = [pillSpot(s), buttonSpot(s)];
  glide(tl, s, toFloat ? pill : button, toFloat ? button : pill, REACH_MS, t);
  click(tl, s, at - CLICK_MS);
};

const LEAD = REACH_MS + CLICK_MS;

/** A step of the cycle: the pointer's reach and click, then the float's motion. */
const step = (
  minimize: boolean,
  timing: Timing,
  play: PieceStep['play'],
  note: string,
): PieceStep => ({
  label: minimize ? 'minimize' : 'restore',
  timing,
  lead: LEAD,
  note,
  hand: reach(minimize),
  play,
});

const show = (tl: Timeline, el: HTMLElement, on: boolean, at: number) =>
  tl.set(el, { opacity: on ? 1 : 0 }, at);

export const MINIMIZE_NOW: PieceStep[] = [
  step(
    true,
    AT_ONCE,
    (s, tl, at) => {
      // As the app's float closing leaves it, so its unfolding back starts there.
      tl.set(floatOf(s), FLOAT_HIDDEN, at);
      show(tl, part(s, 'pill'), true, at);
    },
    'the float is unmounted and its pill drawn in the same frame',
  ),
  step(
    false,
    FLOAT_APPEAR,
    (s, tl, at) => {
      show(tl, part(s, 'pill'), false, at);
      unfold(tl, floatOf(s), FLOAT_APPEAR, at);
    },
    'the pill goes at once; the float mounts again and unfolds in place, as when it opens',
  ),
];

export const MINIMIZE_PROPOSED: PieceStep[] = [
  step(
    true,
    FLOAT_PARK,
    (s, tl, at) => {
      const float = floatOf(s);
      move(tl, float, { ...ontoPill(s), opacity: { from: 1, to: 0 } }, FLOAT_MINIMIZE, at);
      // Off while the float shrinks; landed, the pill is there, its ring lit and fading.
      const cue = part(s, 'pill-cue');
      show(tl, cue, false, at);
      const landed = at + FLOAT_MINIMIZE.duration;
      show(tl, part(s, 'pill'), true, landed);
      move(tl, cue, { opacity: { from: 1, to: 0 } }, PILL_CUE, landed);
    },
    `the float shrinks into the pill in ${FLOAT_MINIMIZE.duration}ms; the pill's ring then fades out over ${PILL_CUE.duration}ms`,
  ),
  step(
    false,
    FLOAT_RESTORE,
    (s, tl, at) => {
      const float = floatOf(s);
      show(tl, part(s, 'pill'), false, at);
      move(tl, float, back(ontoPill(s)), FLOAT_RESTORE, at);
      move(tl, float, { opacity: { from: 0, to: 1 } }, FLOAT_RESTORE_FADE, at);
    },
    `the float grows out of the pill, fading in over ${FLOAT_RESTORE_FADE.duration}ms`,
  ),
];

/** The pointer on the pill's place: where a pass starts. */
export const placePointer = (s: HTMLElement) => putPointer(s, pillSpot(s));
