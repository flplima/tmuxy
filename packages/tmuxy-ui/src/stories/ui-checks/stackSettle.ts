/**
 * How the stack demos (`stackDemoSteps.ts`) move a stack from one state to
 * another. A demo's stage draws the stack as it starts (the base scene) and
 * each later state as a hidden layer over it, measured and never shown
 * unless a step lands on it. A step moves every pane of the base from its
 * box in one state to its box in the other, and carries a folded card's step
 * back (how far it stands in, how faint it is) along, so the look follows
 * the boxes; the loop keeps each cursor on its pane. A pane in only one of
 * the states comes in from an edge, or goes to it.
 */

import type { Timeline } from 'animejs';
import { part } from './demoParts';
import { find } from './mockStages';
import { relativeBox } from './drawnCompare';
import { move } from './motionEntry';
import type { Frame } from './motionCompare';
import type { Timing } from './motionReference';
import { stackFade, stackInset } from '../../domain/stackFold';

const BOX = ['left', 'top', 'width', 'height'] as const;
type Box = (typeof BOX)[number];
const px = (v: number) => `${v}px`;

/** A state's root: the stage (its base scene) for 0, else its layer. */
const rootOf = (s: HTMLElement, state: number) => (state === 0 ? s : part(s, `layer-${state}`));

/** Whether `el` is the base scene's, not a layer's. */
const inBase = (el: Element) => !el.closest('[data-part^="layer-"]');

/** The base scene's grid, which every box is measured against. */
const gridOf = (s: HTMLElement) => find(s, '.uim-grid');

export interface StateBox extends Frame {
  /** What else the look of the pane is drawn from: its rows, its text rows, its step back. */
  vars: Record<string, number>;
}

/** The look's variables a pane carries from one state to the next, and those in px. */
const VARS = ['--rows', '--text-rows', '--sy', '--sh', '--uim-stack-in', '--uim-stack-fade'];
const IN_PX = new Set(['--sy', '--sh', '--uim-stack-in']);

/** A pane's look variables as `paneVars` wrote them, and its step back as the stack look draws it. */
function varsOf(el: HTMLElement): Record<string, number> {
  const step = Number(el.dataset.stackStep ?? 1);
  const own = (k: string) => parseFloat(el.style.getPropertyValue(k)) || 0;
  return {
    '--rows': own('--rows'),
    '--text-rows': own('--text-rows'),
    '--sy': own('--sy'),
    '--sh': own('--sh'),
    '--uim-stack-in': stackInset(step),
    '--uim-stack-fade': stackFade(step),
  };
}

/**
 * Each pane's box in a state, in the base grid's px; `absent` panes of the
 * base are left out (drawn there hidden, until a step brings them in).
 */
export function boxesOf(s: HTMLElement, state: number, absent: string[] = []) {
  const grid = gridOf(s);
  const out = new Map<string, StateBox>();
  const els = rootOf(s, state).querySelectorAll<HTMLElement>('.uim-pane[data-pane-id]');
  for (const el of els) {
    const id = el.dataset.paneId!;
    if (state === 0 && (!inBase(el) || absent.includes(id))) continue;
    out.set(id, { ...relativeBox(el, grid), opacity: 1, vars: varsOf(el) });
  }
  return out;
}

/** The base scene's panes, by id. */
const baseEls = (s: HTMLElement) =>
  [...gridOf(s).querySelectorAll<HTMLElement>('.uim-pane[data-pane-id]')].map(
    (el) => [el.dataset.paneId!, el] as const,
  );

/** Where a pane that is in one state only comes from, or goes: the bottom edge of its box. */
const edgeOf = (b: StateBox): StateBox => ({ ...b, top: b.top + b.height, height: 0 });

const spelled = (k: string, v: number) => (BOX.includes(k as never) || IN_PX.has(k) ? px(v) : v);

/** A pane from `start` to `stop` on `timing` from `at`: its box and its look, or at once. */
export function carryPane(
  tl: Timeline,
  el: HTMLElement,
  start: StateBox,
  stop: StateBox,
  timing: Timing,
  at: number,
  /** Every key, not only those that change: a pane that jumps to `start` first (a swap). */
  all = false,
) {
  const keys = [...BOX, ...VARS];
  const value = (b: StateBox, k: string) => (k in b.vars ? b.vars[k] : b[k as Box]);
  const changed = keys.filter((k) => all || value(start, k) !== value(stop, k));
  if (changed.length === 0) return;
  if (timing.duration === 0) {
    tl.set(el, Object.fromEntries(changed.map((k) => [k, spelled(k, value(stop, k))])), at);
    return;
  }
  const props = changed.map((k) => [
    k,
    { from: spelled(k, value(start, k)), to: spelled(k, value(stop, k)) },
  ]);
  move(tl, el, Object.fromEntries(props), timing, at);
}

export interface Settle {
  from: number;
  to: number;
  timing: Timing;
  /** Base panes drawn hidden: not in state 0. */
  absent?: string[];
  /** Panes already where `to` puts them (they made room while the pointer was there). */
  moved?: string[];
  /** Two panes that trade places at once first (a swap), then move on to `to`. */
  swapped?: [string, string];
  /** The panes carried by the hand: every other pane that moves hides its title until it lands. */
  carried?: string[];
  /** A pane coming in fades in on this; one going fades out on `fadeOut`. At once when not given. */
  fadeIn?: Timing;
  fadeOut?: Timing;
  /** Show the `to` layer once the motion is over: its look (the keyboard's pane, its cursor) differs. */
  land?: boolean;
}

/** Every pane of the base from its box in `from` to its box in `to`, on `timing`, from `at`. */
export function settle(s: HTMLElement, tl: Timeline, at: number, o: Settle) {
  const a = boxesOf(s, o.from, o.absent);
  const b = boxesOf(s, o.to, o.absent);
  if (o.swapped) {
    const [x, y] = o.swapped;
    const [bx, by] = [a.get(x)!, a.get(y)!];
    // Each held where it is until the swap, a moment before it: a timeline
    // draws a tween's start from the first frame when nothing comes before it.
    for (const [id, box] of [
      [x, bx],
      [y, by],
    ] as const) {
      const keys = [...BOX, ...VARS];
      const held = keys.map((k) => [k, spelled(k, k in box.vars ? box.vars[k] : box[k as Box])]);
      tl.set(paneIn(s, 0, id), Object.fromEntries(held), at - 1);
    }
    a.set(x, by).set(y, bx);
  }
  if (o.from > 0) tl.set(part(s, `layer-${o.from}`), { opacity: 0 }, at);
  for (const [id, el] of baseEls(s)) {
    const [fa, fb] = [a.get(id), b.get(id)];
    if ((!fa && !fb) || o.moved?.includes(id)) continue;
    const jumps = o.swapped?.includes(id) ?? false;
    carryPane(tl, el, fa ?? edgeOf(fb!), fb ?? edgeOf(fa!), o.timing, at, jumps);
    if (o.carried && !o.carried.includes(id) && fa && fb && fa.top !== fb.top) {
      hush(tl, el, at, o.timing);
    }
    if (!fa) {
      if (o.fadeIn) move(tl, el, { opacity: { from: 0, to: 1 } }, o.fadeIn, at);
      else tl.set(el, { opacity: 1 }, at);
    }
    if (!fb) {
      if (o.fadeOut) move(tl, el, { opacity: { from: 1, to: 0 } }, o.fadeOut, at);
      else tl.set(el, { opacity: 0 }, at);
    }
  }
  if (o.land && o.to > 0) {
    tl.set(part(s, `layer-${o.to}`), { opacity: 1 }, at + o.timing.duration);
  }
}

/** A card's title hidden while it moves on `timing` from `at`, so it never crosses another. */
function hush(tl: Timeline, el: HTMLElement, at: number, timing: Timing) {
  // Shown at rest, written on the pane so the timeline reads its start from it.
  el.style.setProperty('--uim-head-on', '1');
  tl.set(el, { '--uim-head-on': 0 }, at);
  tl.set(el, { '--uim-head-on': 1 }, at + timing.duration);
}

/** The panes `ids` of the base, from their boxes in `from` to those in `to`: making room. */
export function makeRoom(
  s: HTMLElement,
  tl: Timeline,
  at: number,
  o: { from: number; to: number; ids: string[]; timing: Timing },
) {
  const [a, b] = [boxesOf(s, o.from), boxesOf(s, o.to)];
  for (const id of o.ids) {
    const el = paneIn(s, 0, id);
    carryPane(tl, el, a.get(id)!, b.get(id)!, o.timing, at);
    hush(tl, el, at, o.timing);
  }
}

/** `el`'s box in the pointer's parent's px: a point on it at `fx`, `fy`. */
export function pointOn(s: HTMLElement, el: Element, fx = 0.5, fy = 0.5) {
  const b = relativeBox(el, part(s, 'pointer').offsetParent ?? s);
  return { x: b.left + b.width * fx, y: b.top + b.height * fy };
}

/** A pane of a state, by id: the base's own, or the one its layer draws. */
export const paneIn = (s: HTMLElement, state: number, id: string) =>
  [...rootOf(s, state).querySelectorAll<HTMLElement>(`.uim-pane[data-pane-id="${id}"]`)].find(
    (el) => state > 0 || inBase(el),
  )!;

/** Puts a piece over `box` (in the base grid's px), at once. */
export function cover(s: HTMLElement, piece: HTMLElement, box: Frame) {
  const grid = relativeBox(gridOf(s), piece.offsetParent ?? s);
  piece.style.left = px(grid.left + box.left);
  piece.style.top = px(grid.top + box.top);
  piece.style.width = px(box.width);
  piece.style.height = px(box.height);
}
