/**
 * The pane group demos' steps (`motionsGroups.tsx`), over a desktop stage of
 * two panes (`make` on the left, `git` on the right, the one with the
 * keyboard) and a layer of the same session once `git` has joined `make`'s
 * group: one pane, its header shared out between the two members. Each pass
 * goes into the group and back out, so it ends where it began. Today's steps
 * play what the app does (a drop on a header, a member's tab dragged out,
 * the group's changes landing on the pane clock or at once); the proposed
 * ones play the Shift drags and the motions of `motionProposals.ts`.
 */

import type { Timeline } from 'animejs';
import { part } from './demoParts';
import { boxFor, pane } from './mockStages';
import { move, type Step } from './motionEntry';
import { relativeBox } from './drawnCompare';
import type { Frame } from './motionCompare';
import { AT_ONCE, PANE_ENTER, type Timing } from './motionReference';
import {
  GROUP_CUE,
  GROUP_GHOST_OPACITY,
  GROUP_JOIN,
  GROUP_JOIN_FADE,
  GROUP_LEAVE,
  GROUP_SWITCH,
  SPLIT_FADE_IN,
} from './motionProposals';
import {
  click,
  CLICK_MS,
  glide,
  handPace,
  holdShift,
  press,
  REACH_MS,
  spot,
  type Pt,
} from './pointer';

type PieceStep = Step<HTMLElement>;

/** A pane lifted by a drag (`.pane-dragging`, styles/pane-layout.css). */
export const DRAGGED_OPACITY = 0.85;

/** How long a drag across from one pane to the other takes the hand. */
export const DRAG_MS = 2 * REACH_MS;

/** A drag out of a header: to the member's tab, a press, then across to where it lands. */
export const OUT_MS = REACH_MS + DRAG_MS;

const BOX = ['left', 'top', 'width', 'height'] as const;
const px = (v: number) => `${v}px`;

/** An element of the grouped layer, by selector. */
const inLayer = (s: HTMLElement, selector: string) =>
  part(s, 'layer-1').querySelector<HTMLElement>(selector)!;

/** Every place the demos need, read off the stage before its cycle is built. */
function spots(s: HTMLElement) {
  const [make, git] = [pane(s, '%0'), pane(s, '%1')];
  const grouped = inLayer(s, '[data-pane-id="%0"]');
  const share = inLayer(s, '[data-share="git"]');
  const inGrid = (el: HTMLElement): Frame => ({
    ...relativeBox(el, make.offsetParent ?? make),
    opacity: 1,
  });
  return {
    make,
    git,
    /** Where the pointer takes `git` by its header, and where it rests at the start of a pass. */
    gitHead: spot(s, git.querySelector('.uim-head')!),
    /** Anywhere on `make`: its middle (a Shift drag), or its header's right end (a drop today). */
    makeMiddle: spot(s, make, 0.5, 0.5),
    makeHead: spot(s, make.querySelector('.uim-head')!, 0.9, 0.5),
    /** `git`'s tab in the group's header. */
    shareSpot: spot(s, share),
    /** The right half of the grouped pane, where `git` is dropped to leave. */
    rightHalf: spot(s, grouped, 0.75, 0.55),
    boxes: {
      make: inGrid(make),
      git: inGrid(git),
      grouped: inGrid(grouped),
      share: inGrid(share),
    },
  };
}

/** A pane's box moving from `a` to `b`. */
const boxMoves = (a: Frame, b: Frame) =>
  Object.fromEntries(BOX.map((k) => [k, { from: a[k], to: b[k] }]));

/** A pane's box, put there at once, gone or shown. */
const placeAt = (tl: Timeline, el: HTMLElement, f: Frame, opacity: number, at: number) =>
  tl.set(el, { ...Object.fromEntries(BOX.map((k) => [k, px(f[k])])), opacity }, at);

/** A piece over `el`'s box (`edit` changing it first). */
function cover(piece: HTMLElement, el: Element, edit = (b: Frame) => b) {
  const box = edit({ ...boxFor(piece, el), opacity: 1 });
  for (const k of BOX) piece.style.setProperty(k, px(box[k]));
}

/** Where the chip sits from the pointer: above and right of it, clear of the Shift cap below. */
const CHIP = { x: 16, y: -26 };

/** The chip's place by the pointer at `p`. */
const chipAt = (p: Pt) => ({ left: px(p.x + CHIP.x), top: px(p.y + CHIP.y) });

/** The drag chip (proposed: the dragged pane's title, by the pointer) moving from `a` to `b`. */
function carry(tl: Timeline, s: HTMLElement, a: Pt, b: Pt, ms: number, at: number) {
  const chip = part(s, 'chip');
  const [from, to] = [a, b].map((p) => ({ x: p.x + CHIP.x, y: p.y + CHIP.y }));
  tl.set(chip, { opacity: 1, left: px(from.x), top: px(from.y) }, at);
  move(
    tl,
    chip,
    { left: { from: from.x, to: to.x }, top: { from: from.y, to: to.y } },
    handPace(ms),
    at,
  );
}

/** A piece faded in over `timing`, at `at`; or out. */
const fade = (tl: Timeline, el: HTMLElement, on: boolean, timing: Timing, at: number) =>
  move(tl, el, { opacity: on ? { from: 0, to: 1 } : { from: 1, to: 0 } }, timing, at);

/**
 * `git`'s tab in the group's header kept as an empty place while the leave
 * ghost carries its glyph and title, so the two are never drawn over each
 * other: its face faded out and its ground faint, or back as it was.
 */
function emptyShare(tl: Timeline, s: HTMLElement, empty: boolean, timing: Timing, at: number) {
  const share = inLayer(s, '[data-share="git"]');
  const ground = empty
    ? { from: 1, to: GROUP_GHOST_OPACITY }
    : { from: GROUP_GHOST_OPACITY, to: 1 };
  move(tl, share, { opacity: ground }, timing, at);
  for (const el of share.children) fade(tl, el as HTMLElement, !empty, timing, at);
}

/** The join ghost's box over `make`'s header, and over the group's header once `git` has joined. */
function ghostHeads(s: HTMLElement) {
  const ghost = part(s, 'join-ghost');
  const box = (el: Element): Frame => ({ ...boxFor(ghost, el), opacity: 1 });
  return {
    ghost,
    make: box(pane(s, '%0').querySelector('.uim-head')!),
    grouped: box(inLayer(s, '[data-pane-id="%0"] .uim-head')),
  };
}

/** Puts the drop pieces where they go and the pointer on `git`'s header: a pass's start. */
export function placeGroup(s: HTMLElement) {
  const g = spots(s);
  cover(part(s, 'cue'), g.make);
  cover(part(s, 'ghost'), g.git);
  cover(part(s, 'join-ghost'), g.make.querySelector('.uim-head')!);
  // The half `git` takes when it leaves: its own box beside `make`.
  cover(part(s, 'leave-ghost'), g.git);
  cover(part(s, 'whole'), inLayer(s, '[data-pane-id="%0"]'));
  // The app's mark for a drop at the end of a header: a 3px bar inside its right edge.
  cover(part(s, 'mark'), g.make.querySelector('.uim-head')!, (b) => ({
    ...b,
    left: b.left + b.width - 3,
    width: 3,
  }));
  const pointer = part(s, 'pointer');
  pointer.style.left = px(g.gitHead.x);
  pointer.style.top = px(g.gitHead.y);
  Object.assign(part(s, 'chip').style, chipAt(g.gitHead));
}

/* Join and leave by a drag. */

/**
 * Today: `git` dragged by its header onto `make`'s header, lifted where it is
 * (`.pane-dragging`), the ghost on its own box and the drop mark at the
 * header's end; released, it is gone at once and `make` grows.
 */
const JOIN_NOW: PieceStep = {
  label: 'drop on the header',
  timing: PANE_ENTER,
  lead: DRAG_MS,
  note: 'the dropped pane goes at once; the pane left grows, as after a close',
  hand: (s, tl, t, at) => {
    const g = spots(s);
    press(tl, s, true, t);
    glide(tl, s, g.gitHead, g.makeHead, DRAG_MS, t);
    tl.set(g.git, { opacity: DRAGGED_OPACITY }, t);
    tl.set(part(s, 'ghost'), { opacity: 1 }, t);
    tl.set(part(s, 'mark'), { opacity: 1 }, t + DRAG_MS * 0.8);
    press(tl, s, false, at);
    for (const name of ['ghost', 'mark']) tl.set(part(s, name), { opacity: 0 }, at);
  },
  play: (s, tl, at) => {
    const g = spots(s);
    placeAt(tl, g.git, g.boxes.share, 0, at);
    move(tl, g.make, boxMoves(g.boxes.make, g.boxes.grouped), PANE_ENTER, at);
    tl.set(part(s, 'layer-1'), { opacity: 1 }, at + PANE_ENTER.duration);
  },
};

/** Today: `git`'s tab dragged out onto the right of the grouped pane; it comes back as a split does. */
const LEAVE_NOW: PieceStep = {
  label: 'drag the tab out',
  timing: PANE_ENTER,
  lead: OUT_MS,
  note: 'the member grows out of the whole pane, as a split does today',
  hand: (s, tl, t, at) => {
    const g = spots(s);
    glide(tl, s, g.makeHead, g.shareSpot, REACH_MS, t);
    press(tl, s, true, t + REACH_MS);
    glide(tl, s, g.shareSpot, g.rightHalf, DRAG_MS, t + REACH_MS);
    // Over a pane, the app's ghost marks the pane it would leave beside.
    tl.set(part(s, 'whole'), { opacity: 1 }, t + REACH_MS + DRAG_MS * 0.5);
    press(tl, s, false, at);
    tl.set(part(s, 'whole'), { opacity: 0 }, at);
    glide(tl, s, g.rightHalf, g.gitHead, PANE_ENTER.duration, at);
  },
  play: (s, tl, at) => {
    const g = spots(s);
    tl.set(part(s, 'layer-1'), { opacity: 0 }, at);
    move(
      tl,
      g.git,
      { ...boxMoves(g.boxes.grouped, g.boxes.git), opacity: { from: 0, to: 1 } },
      PANE_ENTER,
      at,
    );
    move(tl, g.make, boxMoves(g.boxes.grouped, g.boxes.make), PANE_ENTER, at);
  },
};

/**
 * Proposed: Shift held, `git` dragged anywhere onto `make`, which lights, and
 * `make`'s header splits to show the ghost of the tab `git` would become;
 * released, `git` folds into that tab, and the ghost is the real tab.
 */
const JOIN_PROPOSED: PieceStep = {
  label: 'Shift-drag onto make',
  timing: GROUP_JOIN,
  lead: DRAG_MS,
  note: `over make, its header splits in two and a ghost tab shows where git goes, over ${GROUP_CUE.duration}ms; released, git folds into that tab, fading over ${GROUP_JOIN_FADE.duration}ms`,
  hand: (s, tl, t, at) => {
    const g = spots(s);
    holdShift(tl, s, true, t);
    press(tl, s, true, t);
    glide(tl, s, g.gitHead, g.makeMiddle, DRAG_MS, t);
    carry(tl, s, g.gitHead, g.makeMiddle, DRAG_MS, t);
    fade(tl, part(s, 'cue'), true, GROUP_CUE, t + DRAG_MS * 0.5);
    fade(tl, part(s, 'join-ghost'), true, GROUP_CUE, t + DRAG_MS * 0.5);
    press(tl, s, false, at);
    holdShift(tl, s, false, at);
    tl.set(part(s, 'chip'), { opacity: 0 }, at);
    fade(tl, part(s, 'cue'), false, GROUP_JOIN, at);
  },
  play: (s, tl, at) => {
    const g = spots(s);
    const heads = ghostHeads(s);
    move(tl, g.git, boxMoves(g.boxes.git, g.boxes.share), GROUP_JOIN, at);
    fade(tl, g.git, false, GROUP_JOIN_FADE, at);
    move(tl, g.make, boxMoves(g.boxes.make, g.boxes.grouped), GROUP_JOIN, at);
    // The split header grows with `make`; landed, the group's own tabs take its place.
    move(tl, heads.ghost, boxMoves(heads.make, heads.grouped), GROUP_JOIN, at);
    tl.set(part(s, 'layer-1'), { opacity: 1 }, at + GROUP_JOIN.duration);
    placeAt(tl, heads.ghost, heads.make, 0, at + GROUP_JOIN.duration);
  },
};

/**
 * Proposed: Shift held, `git`'s tab dragged out onto the right half, where a
 * ghost of the pane (its header too) shows the half the split gives it; the
 * group stays as it is until the drop, and `git` opens out of its tab into
 * the ghost's box.
 */
const LEAVE_PROPOSED: PieceStep = {
  label: 'Shift-drag the tab out',
  timing: GROUP_LEAVE,
  lead: OUT_MS,
  note: `a ghost pane shows the half git would take, over ${GROUP_CUE.duration}ms; released, git opens out of its tab into it, fading in over ${SPLIT_FADE_IN.duration}ms`,
  hand: (s, tl, t, at) => {
    const g = spots(s);
    glide(tl, s, g.makeMiddle, g.shareSpot, REACH_MS, t);
    holdShift(tl, s, true, t + REACH_MS);
    press(tl, s, true, t + REACH_MS);
    glide(tl, s, g.shareSpot, g.rightHalf, DRAG_MS, t + REACH_MS);
    carry(tl, s, g.shareSpot, g.rightHalf, DRAG_MS, t + REACH_MS);
    fade(tl, part(s, 'leave-ghost'), true, GROUP_CUE, t + REACH_MS + DRAG_MS * 0.5);
    emptyShare(tl, s, true, GROUP_CUE, t + REACH_MS + DRAG_MS * 0.5);
    press(tl, s, false, at);
    holdShift(tl, s, false, at);
    // Gone, and back by `git`'s header, where the next pass takes it.
    tl.set(part(s, 'chip'), { opacity: 0, ...chipAt(g.gitHead) }, at);
    fade(tl, part(s, 'leave-ghost'), false, GROUP_CUE, at);
    // The layer goes at the drop; its tab is whole again for the next join.
    emptyShare(tl, s, false, AT_ONCE, at);
    glide(tl, s, g.rightHalf, g.gitHead, GROUP_LEAVE.duration, at);
  },
  play: (s, tl, at) => {
    const g = spots(s);
    tl.set(part(s, 'layer-1'), { opacity: 0 }, at);
    move(tl, g.git, boxMoves(g.boxes.share, g.boxes.git), GROUP_LEAVE, at);
    fade(tl, g.git, true, SPLIT_FADE_IN, at);
    move(tl, g.make, boxMoves(g.boxes.grouped, g.boxes.make), GROUP_LEAVE, at);
  },
};

export const GROUP_DRAG_NOW: PieceStep[] = [JOIN_NOW, LEAVE_NOW];
export const GROUP_DRAG_PROPOSED: PieceStep[] = [JOIN_PROPOSED, LEAVE_PROPOSED];

/* Switching the member a group shows. */

/** The group's two tabs in its header, where the pointer clicks. */
const tabSpots = (s: HTMLElement): [Pt, Pt] =>
  ['make', 'git'].map((title) =>
    spot(s, pane(s, '%0').querySelector(`[data-share="${title}"]`)!, 0.5, 0.5),
  ) as [Pt, Pt];

/** The pointer onto the other tab and a click; the layer showing `git` comes in on `timing`. */
const switchSteps = (timing: Timing): PieceStep[] =>
  [true, false].map((toGit) => ({
    label: toGit ? 'click git' : 'click make',
    timing,
    lead: REACH_MS + CLICK_MS,
    ...(timing === AT_ONCE ? { note: 'the shown member changes at once' } : {}),
    hand: (s, tl, t, at) => {
      const [make, git] = tabSpots(s);
      glide(tl, s, toGit ? make : git, toGit ? git : make, REACH_MS, t);
      click(tl, s, at - CLICK_MS);
    },
    play: (s, tl, at) => {
      const layer = part(s, 'layer-1');
      if (timing === AT_ONCE) tl.set(layer, { opacity: toGit ? 1 : 0 }, at);
      else fade(tl, layer, toGit, timing, at);
    },
  }));

export const GROUP_SWITCH_NOW = switchSteps(AT_ONCE);
export const GROUP_SWITCH_PROPOSED = switchSteps(GROUP_SWITCH);

/** The pointer on the `make` tab: where a switch pass starts. */
export const placeSwitch = (s: HTMLElement) => {
  const [make] = tabSpots(s);
  const pointer = part(s, 'pointer');
  pointer.style.left = px(make.x);
  pointer.style.top = px(make.y);
};
