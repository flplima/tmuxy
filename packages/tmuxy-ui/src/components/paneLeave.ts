/**
 * A closed pane's way out: a still copy of its last frame that folds to its
 * outer edge and fades, while the panes left grow into its room
 * (`.pane-leaving`, styles/pane-layout.css). The copy is plain DOM, cloned
 * from the pane before React removes it: no component, no live terminal, no
 * listeners. PaneLayoutMorph.ts decides when one starts and when it goes.
 */

import { cssDurationMs } from '../infra/dom/cssTiming';
import type { PaneBox } from '../domain/paneGeometry';
import type { TmuxPane } from '../domain/client';

/** What a leave needs of the pane it copies, read before React removes it. */
export interface LeavingCopy {
  node: HTMLElement;
  /** Where the pane was drawn, mid-transition or not: the copy starts there. */
  from: PaneBox;
  /** The scroll position of its terminal, which a clone does not keep. */
  scrollTop: number;
}

/** The pane's own lifecycle classes: the copy has a lifecycle of its own. */
const LIFECYCLE = [
  'pane-entering',
  'pane-shifting',
  'pane-dragging',
  'pane-zoom-collapsing',
  'pane-zoom-expanding',
  'pane-zoom-reversing',
  'pane-gesture-growing',
  'pane-group-switch-in',
];

/** Attributes that name a live pane, which the copy no longer is. */
const NAMES_A_PANE = ['data-pane-id', 'data-pane-key', 'data-testid', 'id'];

const SCROLLER = '.pane-scroll-container';
const CURSOR = '.terminal-cursor';

/** What a hover, a transition or a blink changes in how a pane is drawn. */
const DRAWN = ['opacity', 'color', 'background-color', 'filter'];

/**
 * Holds the copy's chrome and cursor as `node` draws them now. A clone is
 * under no pointer and starts its animations over, so left to the stylesheet
 * it would lose the hover (a pane without the keyboard dims again, a hovered
 * icon goes out) and show a cursor that had blinked off. The terminal's rows
 * change with none of these, and are left alone. `copy` is fresh from
 * `cloneNode`: the same elements in the same order.
 */
function holdDrawn(node: HTMLElement, copy: HTMLElement): void {
  const copies = copy.querySelectorAll<HTMLElement>('*');
  node.querySelectorAll<HTMLElement>('*').forEach((el, i) => {
    if (el.closest(SCROLLER) && !el.matches(CURSOR)) return;
    const drawn = getComputedStyle(el);
    const { style } = copies[i];
    for (const name of DRAWN) style.setProperty(name, drawn.getPropertyValue(name));
    style.transition = 'none';
    style.animation = 'none';
  });
}

/**
 * A still copy of `node`, drawn where `node` is drawn now. Only what shows is
 * cloned: what the pane hides (the live screen behind a scroll view) is left
 * out, and a scroll view's rows are already only those around its viewport.
 */
export function copyPane(node: HTMLElement, key: string, className = 'pane-leaving'): LeavingCopy {
  const copy = node.cloneNode(true) as HTMLElement;
  holdDrawn(node, copy);
  for (const hidden of copy.querySelectorAll('[hidden]')) hidden.remove();
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    for (const name of NAMES_A_PANE) el.removeAttribute(name);
  }
  copy.classList.remove(...LIFECYCLE);
  copy.classList.add(className);
  copy.dataset.leavingPane = node.dataset.paneId ?? key;
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  const drawn = getComputedStyle(node);
  return {
    node: copy,
    from: {
      left: parseFloat(drawn.left),
      top: parseFloat(drawn.top),
      width: parseFloat(drawn.width),
      height: parseFloat(drawn.height),
    },
    scrollTop: node.querySelector(SCROLLER)?.scrollTop ?? 0,
  };
}

const EDGE_SLACK_PX = 0.5;

/**
 * Where a closed pane folds to: its edge away from the panes that take its
 * room, at no width (or no height). With no pane taking its room it stays
 * where it is, and only fades.
 */
export function foldedBox(dead: PaneBox, survivors: Iterable<PaneBox>): PaneBox {
  const takers = [...survivors].filter(
    (b) =>
      b.left < dead.left + dead.width &&
      b.left + b.width > dead.left &&
      b.top < dead.top + dead.height &&
      b.top + b.height > dead.top,
  );
  if (takers.length === 0) return dead;
  const from = (side: (b: PaneBox) => boolean) => takers.some(side);
  const right = dead.left + dead.width;
  const bottom = dead.top + dead.height;
  if (from((b) => b.left < dead.left - EDGE_SLACK_PX)) return { ...dead, left: right, width: 0 };
  if (from((b) => b.left + b.width > right + EDGE_SLACK_PX)) return { ...dead, width: 0 };
  if (from((b) => b.top < dead.top - EDGE_SLACK_PX)) return { ...dead, top: bottom, height: 0 };
  if (from((b) => b.top + b.height > bottom + EDGE_SLACK_PX)) return { ...dead, height: 0 };
  return dead;
}

const place = (el: HTMLElement, b: PaneBox) => {
  el.style.left = `${b.left}px`;
  el.style.top = `${b.top}px`;
  el.style.width = `${b.width}px`;
  el.style.height = `${b.height}px`;
};

/** How long a leave runs, as `el` computes its clocks: the fold, or the fade under reduced motion. */
export function leaveMs(el: Element): number {
  return Math.max(
    cssDurationMs(el, '--transition-pane-leave'),
    cssDurationMs(el, '--transition-pane-leave-fade'),
  );
}

/** Puts the copy in `container` where the pane was, as it was scrolled, with no transition. */
export function drawCopy(container: HTMLElement, { node, from, scrollTop }: LeavingCopy): void {
  node.style.transition = 'none';
  place(node, from);
  node.style.opacity = '1';
  container.appendChild(node);
  const scroller = node.querySelector(SCROLLER);
  if (scroller) scroller.scrollTop = scrollTop;
}

/**
 * Draws the copy in `container` where the pane was, then lets its
 * transitions fold it to `to` and fade it. `done` runs once, when the copy
 * runs no transition any more (one turned mid-fold, `refoldLeave`, is waited
 * for too), or after `fallbackMs` if none ever starts.
 */
export function startLeave(
  container: HTMLElement,
  copy: LeavingCopy,
  to: PaneBox,
  fallbackMs: number,
  done: () => void,
): () => void {
  const { node } = copy;
  drawCopy(container, copy);
  node.getBoundingClientRect();
  node.style.transition = '';
  // With no clock for the fold (reduced motion) the copy fades where it is.
  if (cssDurationMs(node, '--transition-pane-leave') > 0) place(node, to);
  node.style.opacity = '0';
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    done();
  };
  const timer = window.setTimeout(finish, fallbackMs);
  const settle = (running: Animation[]) =>
    void Promise.allSettled(running.map((a) => a.finished)).then(() => {
      const still = node.getAnimations();
      if (still.length > 0) settle(still);
      else finish();
    });
  const running = node.getAnimations?.() ?? [];
  if (running.length > 0) settle(running);
  return () => {
    over = true;
    clearTimeout(timer);
  };
}

/**
 * A pane that has just gone. A still copy of it (paneLeave.ts) folds to its
 * outer edge and fades on `--transition-pane-leave` while the entry holds the
 * shift lifecycle open, so `.pane-shifting` grows the survivors into its room
 * on the same clock instead of snapping. A layout change before it is over,
 * or the pane coming back (a kill rolled back), cancels it: the copy goes at
 * once.
 */
export interface LeaveAnim {
  pane: TmuxPane;
  /** The copy and the box it folds to; none when the pane was not drawn. */
  copy?: LeavingCopy;
  to?: PaneBox;
  started?: boolean;
  cancelled?: boolean;
  stop?: () => void;
}

/** The leaves still running: not cancelled. */
export const liveLeaves = (leaves: Map<string, LeaveAnim>) =>
  [...leaves.values()].filter((l) => !l.cancelled).length;

/**
 * The layout's class while a close is folding and no split is opening: the
 * survivors then grow on the leave's clock (`.pane-layout-leaving`).
 */
export const leavingClass = (
  leaves: Map<string, LeaveAnim>,
  enters: ReadonlyMap<string, unknown>,
) => (liveLeaves(leaves) > 0 && enters.size === 0 ? ' pane-layout-leaving' : '');

/**
 * A copy still folding when the same panes are laid out again, as a stack is
 * after a close: it turns to fold away from where the panes taking its room
 * now come from, each counted from its box before to its box now.
 */
export function refoldLeave(
  leave: LeaveAnim,
  before: Map<string, PaneBox>,
  now: Map<string, PaneBox>,
) {
  const { copy } = leave;
  if (leave.cancelled || !copy) return;
  const to = foldedBox(copy.from, swept(before, now));
  // A fold ends at no width or no height: with nothing taking its room now,
  // it keeps the fold it has.
  if (to.width > 0 && to.height > 0) return;
  leave.to = to;
  if (leave.started && cssDurationMs(copy.node, '--transition-pane-leave') > 0) {
    place(copy.node, leave.to);
  }
}

/**
 * Each pane's box now, stretched back over its box before: a card that
 * opens over a closed row reads as coming from where it was folded.
 */
export const swept = (before: Map<string, PaneBox>, now: Map<string, PaneBox>): PaneBox[] =>
  [...now].map(([key, b]) => hull(b, before.get(key) ?? b));

/** The smallest box holding both. */
function hull(a: PaneBox, b: PaneBox): PaneBox {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

/** Every box the same, and the same panes drawn. */
export function sameLayout(a: Map<string, PaneBox>, b: Map<string, PaneBox>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, p] of a) {
    const q = b.get(key);
    if (!q || p.left !== q.left || p.top !== q.top || p.width !== q.width || p.height !== q.height)
      return false;
  }
  return true;
}

/** The same panes drawn, wherever their boxes are. */
export function samePanes(a: Map<string, PaneBox>, b: Map<string, PaneBox>): boolean {
  return a.size === b.size && [...a.keys()].every((key) => b.has(key));
}

/** Takes the copy off the page and lets its clock go. */
export function dropLeave(leave: LeaveAnim) {
  leave.stop?.();
  leave.copy?.node.remove();
}

/**
 * The commit's turn for the leaves: a cancelled copy goes at once, a new one
 * starts folding, and each is dropped when its clock ends (or a timer, where
 * there is no copy to watch). `slackMs` pads the timers as the morph's do.
 */
export function commitLeaves(
  leaves: Map<string, LeaveAnim>,
  container: HTMLElement | null,
  timingRoot: Element,
  slackMs: number,
  bump: () => void,
) {
  for (const [key, leave] of leaves) {
    if (leave.cancelled) {
      dropLeave(leave);
      leaves.delete(key);
      continue;
    }
    if (leave.started) continue;
    leave.started = true;
    const finish = () => {
      dropLeave(leave);
      if (leaves.get(key) === leave) leaves.delete(key);
      bump();
    };
    if (container && leave.copy && leave.to) {
      const fallback = leaveMs(timingRoot) * 4 + slackMs;
      leave.stop = startLeave(container, leave.copy, leave.to, fallback, finish);
    } else {
      const timer = window.setTimeout(finish, leaveMs(timingRoot) + slackMs);
      leave.stop = () => clearTimeout(timer);
    }
  }
}
