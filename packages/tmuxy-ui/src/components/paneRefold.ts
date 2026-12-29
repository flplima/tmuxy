/**
 * The focus moving in a layout with cards (a stack): one pane opens from its
 * card while the one that was open folds into one. Their boxes land at once,
 * so a terminal is never drawn squeezed on its way; what is seen moving is
 * what is in them. The pane that opens slides in from the side its card was
 * on and fades in, over the pane that folded, a still copy sliding and fading
 * out towards the cards; the card it folds into comes in the same way, over a
 * copy of the card that opened, and the other cards slide to their new places.
 *
 * Slides run on the layout's own clock (`--transition-pane-size`), what comes
 * fades in on `--transition-pane-refold-fade` and what goes out on the
 * shorter `--transition-pane-refold-gone`, so two texts are not read at once;
 * under reduced motion only the fades run.
 * The keyframes are in styles/pane-look.css.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PaneBox } from '../domain/paneGeometry';
import { hasOwnBox } from '../domain/paneLook';
import { cssDurationMs } from '../infra/dom/cssTiming';
import { copyPane, drawCopy, liveLeaves, type LeaveAnim, type LeavingCopy } from './paneLeave';
import { ANIM_TIMER_SLACK_MS, type RenderedPaneView } from './PaneLayoutMorph';

type View = ReadonlyMap<string, RenderedPaneView>;

/** How a pane's drawing changes: its card opens, it folds into a card, or its card moves. */
export type RefoldPart = 'open' | 'fold' | 'card';

export interface RefoldPane {
  key: string;
  part: RefoldPart;
  /** From its new place back to where it was, in pixels. */
  back: { x: number; y: number };
}

export interface Refold {
  panes: RefoldPane[];
  copies: { pane: RefoldPane; copy: LeavingCopy }[];
  /** Panes that open, held as tall as the pane that folded until tmux makes them so. */
  held?: { node: HTMLElement; height: string }[];
  /** The one it takes over from, still running. */
  previous?: Refold;
  cancelled?: boolean;
  /** Set once it runs: ends it, its copies off the page. */
  stop?: () => void;
}

const drawnKeys = (view: View) => [...view].filter(([, v]) => !v.hidden && v.box);

const back = (from: PaneBox, to: PaneBox) => ({ x: from.left - to.left, y: from.top - to.top });

/** What the pane `key` does between two views, `still` when nothing; null when it was not drawn before. */
function partOf(
  key: string,
  was: RenderedPaneView | undefined,
  now: RenderedPaneView,
): RefoldPane | 'still' | null {
  if (!was?.box || was.hidden || !now.box) return null;
  const card = hasOwnBox(now.pane);
  const moved = back(was.box, now.box);
  if (card !== hasOwnBox(was.pane)) return { key, part: card ? 'fold' : 'open', back: moved };
  return card && (moved.x !== 0 || moved.y !== 0) ? { key, part: 'card', back: moved } : 'still';
}

/**
 * What each pane does when the focus moved among a layout's cards; null for
 * any other change. The same panes are drawn, at least one opens from its
 * card and at least one folds.
 */
export function refoldPanes(before: View, now: View): RefoldPane[] | null {
  const drawn = drawnKeys(now);
  if (drawn.length !== drawnKeys(before).length) return null;
  const parts = drawn.map(([key, v]) => partOf(key, before.get(key), v));
  if (parts.includes(null)) return null;
  const panes = parts.filter((p): p is RefoldPane => p !== null && p !== 'still');
  const has = (part: RefoldPart) => panes.some((p) => p.part === part);
  return has('open') && has('fold') ? panes : null;
}

const nodeOf = (container: HTMLElement | null, key: string) =>
  container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`) ?? null;

/** A copy of what `key` draws now. A page in it is left out: a copy would load it again. */
function copyOf(container: HTMLElement | null, pane: RefoldPane) {
  const node = nodeOf(container, pane.key);
  if (!node) return [];
  const className = pane.part === 'open' ? 'pane-refold-card' : 'pane-refold-text';
  const copy = copyPane(node, pane.key, className);
  for (const page of copy.node.querySelectorAll('iframe')) page.remove();
  return [{ pane, copy }];
}

/**
 * Notes this render's refold; called in the render phase, while the DOM still
 * draws the state before, and safe to call twice. A change that is not one
 * leaves the one running; a zoom, a split or a close ends it, as `enabled`
 * off does.
 */
export function detectRefold({
  enabled,
  zoomedPaneId,
  enters,
  leaves,
  refold,
  prevView,
  currView,
  container,
}: {
  enabled: boolean;
  zoomedPaneId: string | null;
  enters: ReadonlyMap<string, unknown>;
  leaves: Map<string, LeaveAnim>;
  refold: React.MutableRefObject<Refold | null>;
  prevView: View | null;
  currView: View;
  container: HTMLElement | null;
}): void {
  const running = refold.current;
  const free = zoomedPaneId === null && enters.size === 0 && liveLeaves(leaves) === 0;
  if (!enabled || !free || !prevView) {
    if (running) running.cancelled = true;
    return;
  }
  if (running && !running.stop) return;
  const panes = refoldPanes(prevView, currView);
  if (!panes) return;
  refold.current = {
    panes,
    copies: panes.filter((p) => p.part !== 'card').flatMap((p) => copyOf(container, p)),
    ...(running && { previous: running }),
  };
}

/** The class that keeps the panes' boxes from gliding while what is in them does. */
export const refoldClass = (refold: Refold | null) =>
  refold && !refold.cancelled ? ' pane-layout-refolding' : '';

const px = (x: number, y: number) => `${x}px ${y}px`;

/** `d`, no further than `most`. */
const upTo = (d: number, most: number) => Math.sign(d) * Math.min(Math.abs(d), most);

/** What slides and fades: the text of an open pane, inside its box, or a card whole. */
const moving = (node: HTMLElement | null, card: boolean) =>
  card ? node : (node?.querySelector<HTMLElement>('.pane-wrapper') ?? null);

/**
 * The panes that open where a taller one folded. The layout's drawing comes a
 * moment before tmux resizes the pane, which would leave the rest of the room
 * with no surface under the text for a frame or two.
 */
function hold(container: HTMLElement, { panes, copies }: Refold): NonNullable<Refold['held']> {
  return panes.flatMap(({ key, part }) => {
    const node = part === 'open' ? nodeOf(container, key) : null;
    if (!node) return [];
    const { top, height } = node.style;
    const room = copies.find(
      ({ pane, copy }) => pane.part === 'fold' && Math.abs(copy.from.top - parseFloat(top)) < 1,
    )?.copy.from.height;
    if (room === undefined || room <= parseFloat(height)) return [];
    node.style.minHeight = `${room}px`;
    return [{ node, height }];
  });
}

/** Lets go of the held panes whose own height has changed, or of `all`. */
function release(refold: Refold, all = false): void {
  refold.held = refold.held?.filter(({ node, height }) => {
    if (!all && node.style.height === height) return true;
    node.style.minHeight = '';
    return false;
  });
}

/**
 * Runs `refold` on the panes just committed: `slide` is how far, at most, a
 * pane coming or going slides. `done` runs once, when nothing moves any more.
 */
export function startRefold(
  container: HTMLElement,
  refold: Refold,
  slide: number,
  done: () => void,
): void {
  const played: HTMLElement[] = [];
  const play = (el: HTMLElement | null, by: string, animation: string) => {
    if (!el) return;
    el.style.setProperty('--refold-by', by);
    el.style.animation = animation;
    played.push(el);
  };
  const SLIDE = 'var(--transition-pane-size)';
  const FADE = 'var(--transition-pane-refold-fade)';
  const GONE = 'var(--transition-pane-refold-gone)';

  for (const { pane, copy } of refold.copies) {
    drawCopy(container, copy);
    const by = px(-upTo(pane.back.x, slide), -upTo(pane.back.y, slide));
    play(
      moving(copy.node, pane.part === 'open'),
      by,
      `pane-refold-away ${SLIDE} both, pane-refold-out ${GONE} both`,
    );
  }
  for (const { key, part, back: from } of refold.panes) {
    const el = moving(nodeOf(container, key), part !== 'open');
    if (part === 'card') play(el, px(from.x, from.y), `pane-refold-slide ${SLIDE}`);
    else {
      const by = px(upTo(from.x, slide), upTo(from.y, slide));
      play(el, by, `pane-refold-slide ${SLIDE}, pane-refold-in ${FADE}`);
    }
  }

  refold.held = hold(container, refold);

  let over = false;
  const stop = () => {
    over = true;
    release(refold, true);
    clearTimeout(timer);
    for (const { copy } of refold.copies) copy.node.remove();
    for (const el of played) {
      el.style.animation = '';
      el.style.removeProperty('--refold-by');
    }
  };
  const finish = () => {
    if (over) return;
    stop();
    done();
  };
  const longest = Math.max(
    cssDurationMs(container, '--transition-pane-size'),
    cssDurationMs(container, '--transition-pane-refold-fade'),
  );
  const timer = window.setTimeout(finish, longest * 4 + ANIM_TIMER_SLACK_MS);
  const running = played.flatMap((el) => el.getAnimations?.() ?? []);
  if (running.length > 0) void Promise.allSettled(running.map((a) => a.finished)).then(finish);
  refold.stop = stop;
}

/** After the commit: starts the refold the render noted, and ends one cancelled or taken over. */
export function useRefoldCommit(
  refold: React.MutableRefObject<Refold | null>,
  containerRef: React.RefObject<HTMLElement | null>,
  slide: number,
  bump: () => void,
): void {
  useLayoutEffect(() => {
    const now = refold.current;
    if (!now) return;
    now.previous?.stop?.();
    delete now.previous;
    release(now);
    if (now.cancelled) {
      now.stop?.();
      refold.current = null;
    } else if (!now.stop && containerRef.current) {
      startRefold(containerRef.current, now, slide, () => {
        if (refold.current === now) refold.current = null;
        bump();
      });
    }
  });
  useEffect(
    () => () => {
      refold.current?.stop?.();
      refold.current = null;
    },
    [refold],
  );
}

export const useRefold = () => useRef<Refold | null>(null);
