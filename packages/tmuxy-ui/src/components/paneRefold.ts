/**
 * The focus moving in a layout with cards (a stack): one pane opens from its
 * card while the one that was open folds into one, and the whole deck turns.
 * Their boxes land at once, so a terminal is never drawn squeezed on its way;
 * the panes are then slid, whole, from where they were.
 *
 * While it turns every pane is a whole card: as tall as the open one, opaque,
 * behind or in front of the others. Nothing fades to take its place; what is
 * seen of a pane is what the ones in front of it leave.
 *
 * The deck is a ring, and one pane goes round its end (`goesRound`), in front
 * of the rest: the one that folds slides off the far edge of the open place,
 * away from the cards. The pane that opens comes from the back to the front:
 * it passes each card where the two are at one place (`depthsOf`), and the
 * card of the pane that slid off is behind it, seen once it has moved on. The
 * other way round is the same run back.
 *
 * Slides, widths and strengths run on `--transition-pane-refold`; the text of
 * a terminal comes and goes on `--transition-pane-refold-fade`, all that runs
 * under reduced motion. The keyframes are in styles/pane-look.css.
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
  /**
   * Set when it goes round the deck's end: how far, and which way, its open
   * place is from the edge it slides off or in by, in pixels.
   */
  round?: { x: number; y: number };
  /** The card it opens from or folds into, against its open box; of one that goes round, that card's own. */
  card?: { scale: number; shift: number; opacity: number };
  /** Its place from back to front, as the turn starts and as it ends, and the most it may be. */
  depth?: { from: number; to: number; most?: number };
}

export interface Refold {
  panes: RefoldPane[];
  copies: { pane: RefoldPane; copy: LeavingCopy }[];
  /** Panes held as tall as the open one while the deck turns; one that opens, until tmux makes it so. */
  held?: { node: HTMLElement; height: string; opens: boolean }[];
  /** The one it takes over from, still running. */
  previous?: Refold;
  cancelled?: boolean;
  /** Set once it runs: ends it, its copies off the page. */
  stop?: () => void;
}

const drawnKeys = (view: View) => [...view].filter(([, v]) => !v.hidden && v.box);

const back = (from: PaneBox, to: PaneBox) => ({ x: from.left - to.left, y: from.top - to.top });

/** How `card`, a pane's drawing as a card, stands in its open box `width` wide. */
function cardIn({ pane: { look } }: RenderedPaneView, width: number): RefoldPane['card'] {
  const { left = 0, right = 0 } = look?.inset ?? {};
  return {
    scale: width > 0 ? (width - left - right) / width : 1,
    shift: (left - right) / 2,
    opacity: look?.opacity ?? 1,
  };
}

/** What the pane `key` does between two views, `still` when it is no card; null when it was not drawn before. */
function partOf(
  key: string,
  was: RenderedPaneView | undefined,
  now: RenderedPaneView,
): RefoldPane | 'still' | null {
  if (!was?.box || was.hidden || !now.box) return null;
  const card = hasOwnBox(now.pane);
  const moved = back(was.box, now.box);
  if (card !== hasOwnBox(was.pane)) {
    const [folded, open] = card ? [now, was.box] : [was, now.box];
    return { key, part: card ? 'fold' : 'open', back: moved, card: cardIn(folded, open.width) };
  }
  return card ? { key, part: 'card', back: moved } : 'still';
}

const centre = (b: PaneBox) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });

/**
 * Which part goes round the deck's end, and how far. The card next to the
 * open place is the end: it is the one that folds, unless the pane that opens
 * had the nearer card. The far edge is the one away from the opening card.
 */
function goesRound(panes: RefoldPane[], before: View, now: View) {
  const { key: opens } = panes.find((p) => p.part === 'open')!;
  const { key: folds } = panes.find((p) => p.part === 'fold')!;
  const place = before.get(folds)!.box!;
  const card = before.get(opens)!.box!;
  const from = (b: PaneBox) => {
    const [c, p] = [centre(b), centre(place)];
    return { x: p.x - c.x, y: p.y - c.y };
  };
  const way = from(card);
  // Panes side by side in a row are as far from the cards as each other.
  const axis: 'x' | 'y' =
    card.top + card.height <= place.top ||
    place.top + place.height <= card.top ||
    Math.abs(way.y) >= Math.abs(way.x)
      ? 'y'
      : 'x';
  const far = (b: PaneBox) => Math.abs(from(b)[axis]);
  const part: RefoldPart = far(card) < far(now.get(folds)!.box!) ? 'open' : 'fold';
  const size = axis === 'y' ? place.height : place.width;
  const by = (Math.sign(way[axis]) || 1) * size;
  return { part, axis, round: axis === 'y' ? { x: 0, y: by } : { x: by, y: 0 } };
}

/** The front of the deck, at the open place. */
const FRONT = 100_000;

/**
 * Each pane's place from back to front: the nearer the open place, the nearer
 * the front, to a tenth of a pixel. It changes in step with the slide, so any
 * two panes change places just where they meet, one covering the other. The
 * card of the pane that goes round the deck's end is in its place from the
 * start, so it stays behind the one that slides over it until that one is past.
 */
function depthsOf(panes: RefoldPane[], before: View, now: View, axis: 'x' | 'y') {
  const side = axis === 'y' ? 'top' : 'left';
  const boxOf = (view: View, { key }: RefoldPane) => view.get(key)!.box![side];
  const place = boxOf(before, panes.find((p) => p.part === 'fold')!);
  const at = (view: View, pane: RefoldPane) =>
    FRONT - Math.round(Math.abs(boxOf(view, pane) - place) * 10);
  const through = panes.find((p) => p.part !== 'card' && !p.round)!;
  const depth = { from: at(before, through), to: at(now, through) };
  return (pane: RefoldPane): RefoldPane['depth'] => {
    if (pane.round) {
      const most = at(pane.part === 'fold' ? now : before, pane);
      return { from: depth.from - 1, to: depth.to - 1, most };
    }
    return pane.part === 'card' ? { from: at(before, pane), to: at(now, pane) } : depth;
  };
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
  if (!has('open') || !has('fold')) return null;
  const { part, axis, round } = goesRound(panes, before, now);
  const turned = panes.map((p) => (p.part === part ? { ...p, round } : p));
  const depthOf = depthsOf(turned, before, now, axis);
  return turned.map((p) => ({ ...p, depth: depthOf(p) }));
}

const nodeOf = (container: HTMLElement | null, key: string) =>
  container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`) ?? null;

/**
 * Whether what the pane was is drawn as it goes: the pane that folds, and the
 * card of one that comes in round the end. One that slides out of its card is
 * that card.
 */
const isCopied = ({ part, round }: RefoldPane) => part === 'fold' || (part === 'open' && !!round);

/** A copy of what `key` draws now. A page in it is left out: a copy would load it again. */
function copyOf(container: HTMLElement | null, pane: RefoldPane) {
  const node = nodeOf(container, pane.key);
  if (!node) return [];
  const className = pane.part === 'open' ? 'pane-refold-card' : 'pane-refold-pane';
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
    copies: panes.filter(isCopied).flatMap((p) => copyOf(container, p)),
    ...(running && { previous: running }),
  };
}

/** The class that keeps the panes' boxes from gliding while the panes slide. */
export const refoldClass = (refold: Refold | null) =>
  refold && !refold.cancelled ? ' pane-layout-refolding' : '';

/**
 * Every pane that turns, as tall as the one that was open: a card's box may
 * be only the strip that shows of it, and the layout's drawing comes a moment
 * before tmux resizes the pane that opens.
 */
function hold(container: HTMLElement, { panes, copies }: Refold): NonNullable<Refold['held']> {
  const room = copies.find(({ pane }) => pane.part === 'fold')?.copy.from.height;
  if (room === undefined) return [];
  const nodes = panes.flatMap(({ key, part }) => {
    const node = nodeOf(container, key);
    return node ? [{ node, height: node.style.height, opens: part === 'open' }] : [];
  });
  for (const { pane, copy } of copies) {
    const { node } = copy;
    if (pane.part === 'open') nodes.push({ node, height: node.style.height, opens: false });
  }
  const short = nodes.filter(({ height }) => room > parseFloat(height));
  for (const { node } of short) node.style.minHeight = `${room}px`;
  return short;
}

/** Lets go of the panes that open whose own height has changed, or of `all`. */
function release(refold: Refold, all = false): void {
  refold.held = refold.held?.filter(({ node, height, opens }) => {
    if (!all && (!opens || node.style.height === height)) return true;
    node.style.minHeight = '';
    return false;
  });
}

const SLIDE = 'var(--transition-pane-refold)';
const FADE = 'var(--transition-pane-refold-fade)';
const SLIDE_IN = `pane-refold-slide ${SLIDE}, pane-refold-depth ${SLIDE}`;
const SLIDE_AWAY = `pane-refold-away ${SLIDE} both, pane-refold-depth ${SLIDE} both`;
/** In front of the whole deck. */
const OVER = { from: FRONT + 1, to: FRONT + 1 };

/** How a piece is drawn away from its place, and its animations; `content` is its terminal's own. */
interface Play {
  by: { x: number; y: number };
  card?: RefoldPane['card'];
  depth: RefoldPane['depth'];
  animation: string;
  /** Its header and terminal's, which carry its strength: what is under them stays opaque. */
  inner?: string;
  content?: string;
}

const STILL = { x: 0, y: 0 };

/** `card`'s place in the open box, `by` off it. */
const inCard = (by: { x: number; y: number }, card: RefoldPane['card']) => ({
  by: { x: by.x + (card?.shift ?? 0), y: by.y },
  card,
});

/** How a pane now in its new place comes to it. */
function coming(pane: RefoldPane): Play {
  const { part, back: from, round, card, depth } = pane;
  if (part === 'card') return { by: from, depth, animation: SLIDE_IN };
  if (part === 'fold') {
    // Behind the pane that opens, a step narrower until it is seen; or what its own copy becomes.
    if (!round) return { by: STILL, depth, animation: `pane-refold-hidden ${SLIDE}` };
    return { ...inCard(STILL, card), depth, animation: SLIDE_IN };
  }
  if (round) return { by: round, depth: OVER, animation: SLIDE_IN };
  return {
    ...inCard(from, card),
    depth,
    animation: SLIDE_IN,
    inner: `pane-refold-in ${SLIDE}`,
    content: `pane-refold-text-in ${FADE}`,
  };
}

/** How the copy of what a pane was goes. */
function going(pane: RefoldPane): Play {
  const { part, back: from, round, card, depth } = pane;
  if (part === 'open') {
    return { ...inCard(STILL, card), depth, animation: SLIDE_AWAY };
  }
  if (round) return { by: round, depth: OVER, animation: SLIDE_AWAY };
  return {
    ...inCard({ x: -from.x, y: -from.y }, card),
    depth,
    animation: SLIDE_AWAY,
    inner: `pane-refold-out ${SLIDE} both`,
  };
}

const VARS = [
  '--refold-by',
  '--refold-scale',
  '--refold-dim',
  '--refold-depth-from',
  '--refold-depth',
  'z-index',
];

/** The copy of the pane the focus left, its header as any pane's without it. */
function withoutFocus(copy: HTMLElement): void {
  copy.classList.replace('pane-active', 'pane-inactive');
  for (const el of copy.querySelectorAll<HTMLElement>('.pane-header, .pane-header *')) {
    for (const name of ['color', 'background-color', 'opacity']) el.style.removeProperty(name);
  }
}

/** Runs `refold` on the panes just committed; `done` runs once, when nothing moves any more. */
export function startRefold(container: HTMLElement, refold: Refold, done: () => void): void {
  const played: HTMLElement[] = [];
  const run = (el: HTMLElement | null, animation: string | undefined) => {
    if (!el || !animation) return;
    el.style.animation = animation;
    played.push(el);
  };
  const play = (el: HTMLElement | null, { by, card, depth, animation, inner, content }: Play) => {
    if (!el) return;
    const vars = {
      '--refold-by': `${by.x}px ${by.y}px`,
      ...(card && { '--refold-scale': `${card.scale} 1`, '--refold-dim': card.opacity }),
      '--refold-depth-from': depth?.from ?? 0,
      '--refold-depth': depth?.to ?? 0,
      'z-index': `min(var(--refold-depth), ${depth?.most ?? OVER.to})`,
    };
    for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, `${value}`);
    run(el, animation);
    run(el.querySelector<HTMLElement>('.pane-wrapper'), inner);
    run(el.querySelector<HTMLElement>('.pane-content'), content);
  };

  for (const { pane, copy } of refold.copies) {
    if (pane.part === 'fold') withoutFocus(copy.node);
    drawCopy(container, copy);
    play(copy.node, going(pane));
  }
  for (const pane of refold.panes) play(nodeOf(container, pane.key), coming(pane));

  refold.held = hold(container, refold);

  let over = false;
  const stop = () => {
    over = true;
    release(refold, true);
    clearTimeout(timer);
    for (const { copy } of refold.copies) copy.node.remove();
    for (const el of played) {
      el.style.animation = '';
      for (const name of VARS) el.style.removeProperty(name);
    }
  };
  const finish = () => {
    if (over) return;
    stop();
    done();
  };
  const longest = Math.max(
    cssDurationMs(container, '--transition-pane-refold'),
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
      startRefold(containerRef.current, now, () => {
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
