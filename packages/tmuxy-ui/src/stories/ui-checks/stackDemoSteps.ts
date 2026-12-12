/**
 * The pane stack demos' steps (`motionsStack.tsx`), over stages that draw a
 * stack as it starts and each later state as a hidden layer
 * (`stackSettle.ts`). Each pass ends where it began: a row added is closed
 * again, a row dragged out is dragged back, a card moved is moved back, on
 * the app's timings (`motionReference.ts`).
 */

import type { Timeline } from 'animejs';
import { part } from './demoParts';
import { move, type Step } from './motionEntry';
import {
  GROUP_CUE,
  GROUP_GHOST_OPACITY,
  PANE_FADE_IN,
  PANE_ENTER,
  PANE_LEAVE,
  PANE_LEAVE_FADE,
  STACK_JOIN,
  STACK_LEAVE,
  STACK_SLIDE,
  type Timing,
} from './motionReference';
import { DRAG_MS } from './groupSteps';
import type { Frame } from './motionCompare';
import { glide, handPace, holdShift, press, putPointer, REACH_MS, type Pt } from './pointer';
import { boxesOf, cover, makeRoom, paneIn, pointOn, settle, type Settle } from './stackSettle';

type PieceStep = Step<HTMLElement>;
type At = (s: HTMLElement) => Pt;

const px = (v: number) => `${v}px`;

/** Where the chip sits from the pointer: above and right of it, clear of the Shift cap below. */
const CHIP = { x: 16, y: -26 };

/** A point on pane `id` as state `state` draws it. */
const on =
  (id: string, state = 0, fx = 0.5, fy = 0.6): At =>
  (s) =>
    pointOn(s, paneIn(s, state, id), fx, fy);

/** The line between two cards of state `state`: the top of card `id`, as wide as it. */
const slotAbove = (s: HTMLElement, state: number, id: string) => {
  const b = boxesOf(s, state).get(id)!;
  return { ...b, top: b.top - 1.5, height: 3 };
};

/** The middle of that line, where the pointer lets the card go. */
const slotPoint =
  (state: number, id: string): At =>
  (s) =>
    pointOn(s, paneIn(s, state, id), 0.5, 0);

/** A drag: where it presses, where it lets go, and what shows on the way. */
interface Drag {
  /** Where the pointer is before it goes to press, when it is not there already. */
  reach?: At;
  from: At;
  to: At;
  /** The panes the drag lifts (a row of two lifts both). */
  lifted: string[];
  /** Whether Shift is held. */
  shift: boolean;
  /** The pieces faded in on the way. */
  cues: { piece: string; box: (s: HTMLElement) => Frame }[];
  /** The cards that make room for a ghost card while it shows. */
  room?: { from: number; to: number; ids: string[] };
}

/** How long a drag's pointer moves before its motion: to the press, and across. */
const leadOf = (d: Drag) => (d.reach ? REACH_MS : 0) + DRAG_MS;

/** Where a piece rests between its uses: nowhere, so each pass starts and ends with it there. */
const REST = { left: '0px', top: '0px', width: '0px', height: '0px' };

/** A piece put on `box` from `from` until `until`, at rest before and after. */
function coverFor(
  tl: Timeline,
  s: HTMLElement,
  piece: HTMLElement,
  box: Frame,
  [from, until]: [number, number],
) {
  // Written on the piece too, so the timeline reads its start from it.
  Object.assign(piece.style, REST);
  const probe = document.createElement('div');
  probe.style.position = 'absolute';
  piece.parentElement!.append(probe);
  cover(s, probe, box);
  const { left, top, width, height } = probe.style;
  probe.remove();
  tl.set(piece, { left, top, width, height }, from);
  tl.set(piece, REST, until);
}

/** The chip's place by the pointer at `p`. */
const chipAt = (p: Pt) => ({ left: px(p.x + CHIP.x), top: px(p.y + CHIP.y) });

/** The drag chip moving with the pointer from `a` to `b`. */
function carry(tl: Timeline, s: HTMLElement, a: Pt, b: Pt, at: number) {
  const chip = part(s, 'chip');
  tl.set(chip, { opacity: 1, left: px(a.x + CHIP.x), top: px(a.y + CHIP.y) }, at);
  const path = {
    left: { from: a.x + CHIP.x, to: b.x + CHIP.x },
    top: { from: a.y + CHIP.y, to: b.y + CHIP.y },
  };
  move(tl, chip, path, handPace(DRAG_MS), at);
}

/** The pointer's part of a drag step, its motion starting at `at`. */
const dragHand = (d: Drag) => (s: HTMLElement, tl: Timeline, t: number, at: number) => {
  const [from, to] = [d.from(s), d.to(s)];
  const start = t + (d.reach ? REACH_MS : 0);
  if (d.reach) glide(tl, s, d.reach(s), from, REACH_MS, t);
  press(tl, s, true, start);
  glide(tl, s, from, to, DRAG_MS, start);
  const lifted = d.lifted.map((id) => paneIn(s, 0, id));
  const mid = start + DRAG_MS / 2;
  holdShift(tl, s, d.shift, start);
  carry(tl, s, from, to, start);
  for (const el of lifted) {
    move(tl, el, { opacity: { from: 1, to: GROUP_GHOST_OPACITY } }, GROUP_CUE, start);
  }
  for (const cue of d.cues) {
    const piece = part(s, cue.piece);
    coverFor(tl, s, piece, cue.box(s), [start, at + GROUP_CUE.duration]);
    move(tl, piece, { opacity: { from: 0, to: 1 } }, GROUP_CUE, mid);
    move(tl, piece, { opacity: { from: 1, to: 0 } }, GROUP_CUE, at);
  }
  if (d.room) makeRoom(s, tl, mid, { ...d.room, timing: GROUP_CUE });
  holdShift(tl, s, false, at);
  // Gone, and by the drop: after the last drag of a pass, where the pass starts it.
  tl.set(part(s, 'chip'), { opacity: 0, ...chipAt(to) }, at);
  for (const el of lifted) {
    move(tl, el, { opacity: { from: GROUP_GHOST_OPACITY, to: 1 } }, GROUP_CUE, at);
  }
  press(tl, s, false, at);
};

/** A drag step: the drag, then the stack settling from state `from` to `to`. */
const dragStep = (
  label: string,
  d: Drag,
  how: Omit<Settle, 'timing'> & { timing: Timing },
  note?: string,
): PieceStep => ({
  label,
  timing: how.timing,
  lead: leadOf(d),
  ...(note ? { note } : {}),
  hand: dragHand(d),
  play: (s, tl, at) => settle(s, tl, at, { ...how, carried: d.lifted }),
});

/** A box of pane `id` in state `state`. */
const boxOf = (id: string, state: number) => (s: HTMLElement) => boxesOf(s, state).get(id)!;

/* Add a row (a key) and close it again. */

/** The keys pressed, shown while the motion plays. */
function keys(tl: Timeline, s: HTMLElement, name: string, at: number, ms: number) {
  tl.set(part(s, name), { opacity: 1 }, at);
  tl.set(part(s, name), { opacity: 0 }, at + Math.max(ms, 1));
}

export const ADD_STEPS: PieceStep[] = [
  {
    label: 'press prefix p s',
    timing: PANE_ENTER,
    note: `the new row opens out of the bottom edge and fades in over ${PANE_FADE_IN.duration}ms; the open row folds into the nearest card, the others make room`,
    play: (s, tl, at) => {
      keys(tl, s, 'keys-add', at, PANE_ENTER.duration);
      settle(s, tl, at, {
        from: 0,
        to: 1,
        timing: PANE_ENTER,
        absent: ['%9'],
        land: true,
        fadeIn: PANE_FADE_IN,
      });
    },
  },
  {
    label: 'press prefix x',
    timing: PANE_LEAVE,
    note: `the new row folds to the bottom edge and fades out over ${PANE_LEAVE_FADE.duration}ms; the nearest card opens`,
    play: (s, tl, at) => {
      keys(tl, s, 'keys-close', at, PANE_LEAVE.duration);
      settle(s, tl, at, {
        from: 1,
        to: 0,
        timing: PANE_LEAVE,
        absent: ['%9'],
        fadeOut: PANE_LEAVE_FADE,
      });
    },
  },
];

/** Hides the pane a pass brings in: a pass starts without it. */
export const placeAdd = (s: HTMLElement) => {
  paneIn(s, 0, '%9').style.opacity = '0';
};

/* Drag a row out of the stack beside the open one, and back. */

const TESTS = '%2';
const SHELL = '%3';
const P0 = on(TESTS);

export const REMOVE_STEPS: PieceStep[] = [
  dragStep(
    'Shift-drag tests onto the right half',
    {
      from: P0,
      to: on(SHELL, 0, 0.75, 0.55),
      lifted: [TESTS],
      shift: true,
      cues: [{ piece: 'leave-ghost', box: boxOf(TESTS, 1) }],
    },
    { from: 0, to: 1, timing: STACK_LEAVE },
    `a ghost pane shows the half tests would take, over ${GROUP_CUE.duration}ms; released, it opens out of its card into it, and the cards left close up`,
  ),
  dragStep(
    'Shift-drag tests back into the stack',
    {
      reach: on(SHELL, 0, 0.75, 0.55),
      from: (s) => pointOn(s, paneIn(s, 1, TESTS).querySelector('.uim-head')!),
      to: P0,
      lifted: [TESTS],
      shift: true,
      cues: [{ piece: 'card-ghost', box: boxOf(TESTS, 0) }],
      room: { from: 1, to: 0, ids: ['%0', '%1'] },
    },
    { from: 1, to: 0, timing: STACK_JOIN, moved: ['%0', '%1'] },
    `a ghost card shows where it lands in the fold area while the cards make room, over ${GROUP_CUE.duration}ms; released, it folds into it`,
  ),
];

/* Move a card in the stack, and back: one pane, or a row of two. */

/**
 * The card `ids` dragged from the nearest place up between the two cards
 * above it, and back down; `above` is the card the line shows over.
 */
function reorderSteps(ids: string[], name: string, above: string, nearest: string) {
  const [lead] = ids;
  return [
    dragStep(
      `drag ${name} up between build and ${above}`,
      {
        from: on(lead),
        to: slotPoint(0, above),
        lifted: ids,
        shift: false,
        cues: [{ piece: 'slot', box: (s) => slotAbove(s, 0, above) }],
      },
      { from: 0, to: 1, timing: STACK_SLIDE },
      `a line shows where it goes, over ${GROUP_CUE.duration}ms; released, it slides there and the cards between slide down`,
    ),
    dragStep(
      `drag ${name} back down`,
      {
        reach: slotPoint(0, above),
        from: on(lead, 1, 0.5, 0.5),
        to: on(lead),
        lifted: ids,
        shift: false,
        cues: [{ piece: 'slot', box: (s) => slotAbove(s, 1, SHELL) }],
      },
      { from: 1, to: 0, timing: STACK_SLIDE },
      `the line shows under ${nearest}; released, it slides back to the nearest place`,
    ),
  ];
}

export const REORDER_STEPS = reorderSteps([TESTS], 'tests', '%1', 'logs');

const LINT = '%4';
const TEST = '%5';
export const ROW_STEPS = reorderSteps([LINT, TEST], 'the lint | test row', '%1', 'logs');

/** The pointer where a drag pass starts, on the card it drags first, and the chip by it. */
export const placeOn = (id: string) => (s: HTMLElement) => {
  const start = on(id)(s);
  putPointer(s, start);
  Object.assign(part(s, 'chip').style, chipAt(start));
};
