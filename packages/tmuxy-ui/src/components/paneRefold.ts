/**
 * The focus moving in a layout with cards (a stack): one pane opens from its
 * card while the one that was open folds into one. The deck is put in its new
 * order at once, and every pane glides, whole, from where it was to where it
 * is now, the pane that opens in front from the first frame.
 *
 * The deck is a belt: every pane goes the same way, by as many places. One
 * that would go back over the others goes round the end instead (`belt`): it
 * comes in at its new place from past that edge, while a still copy of what it
 * was goes out past the other, behind the rest.
 *
 * While they move every pane is a whole card, as tall as the open one
 * and opaque; its width is scaled from the card it was, so nothing in it is
 * laid out again on the way. A turn that starts before the last one is over
 * takes each pane from where it is drawn.
 *
 * All of it runs on `--transition-pane-refold`; the text of a pane tmux had
 * at one line comes in on `--transition-pane-refold-fade`, all that runs under
 * reduced motion. The keyframes are in styles/pane-look.css.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PaneBox } from '../domain/paneGeometry';
import { hasOwnBox } from '../domain/paneLook';
import { cssDurationMs } from '../infra/dom/cssTiming';
import { copyPane, drawCopy, liveLeaves, type LeaveAnim, type LeavingCopy } from './paneLeave';
import { ANIM_TIMER_SLACK_MS, type RenderedPaneView } from './PaneLayoutMorph';

type View = ReadonlyMap<string, RenderedPaneView>;

/** How far off its box a pane is drawn, its width against its own, and how strongly. */
export interface Off {
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface RefoldPane {
  key: string;
  /** It opens from its card; the others are cards now. */
  opens: boolean;
  /** How it is drawn as the turn starts, against its new place. */
  from: Off;
  /**
   * Set when it goes round the deck's end: how the copy of what it was is
   * drawn as the turn starts, and where it goes, in pixels.
   */
  leaves?: { from: Off; x: number; y: number };
  /** Its place from back to front, all through the turn. */
  depth: number;
  /** Its text was not there to be seen: tmux had the pane at one line. */
  textComes: boolean;
}

export interface Refold {
  panes: RefoldPane[];
  /** Still copies of the panes that go round the deck's end, and any left of the refold it took over from. */
  copies: { pane: RefoldPane; copy: LeavingCopy }[];
  /** How tall every pane is while they move: as the open one. */
  height: number;
  /** Panes held that tall; one that opens, until tmux makes it so. */
  held?: { node: HTMLElement; height: string; opens: boolean }[];
  /** The one it takes over from, still running. */
  previous?: Refold;
  cancelled?: boolean;
  /** Set once it runs: ends it, leaving its copies to the one that takes over, if any. */
  stop?: (over?: Refold) => void;
}

const drawnKeys = (view: View) => [...view].filter(([, v]) => !v.hidden && v.box);

/** What `view` draws: its card's centre from its box's, how wide the card is, how strong. */
function drawing({ pane: { look }, box }: RenderedPaneView) {
  const { left = 0, right = 0 } = look?.inset ?? {};
  return {
    box: box!,
    shift: (left - right) / 2,
    width: box!.width - left - right,
    opacity: look?.opacity ?? 1,
  };
}

/** What a pane at `now` starts from to be seen where it was, itself drawn `off` its box. */
function startOf(was: RenderedPaneView, now: RenderedPaneView, off: Off | undefined): Off {
  const [a, b] = [drawing(was), drawing(now)];
  const by = off ?? { x: 0, y: 0, scale: 1, opacity: a.opacity };
  const scale = b.width > 0 ? (a.width * by.scale) / b.width : 1;
  const centres = a.box.left + a.box.width / 2 - (b.box.left + b.box.width / 2);
  return {
    x: centres + a.shift * by.scale + by.x - b.shift * scale,
    y: a.box.top + by.y - b.box.top,
    scale,
    opacity: by.opacity,
  };
}

interface Turned {
  key: string;
  view: RenderedPaneView;
  was: RenderedPaneView;
  opens: boolean;
  folds: boolean;
}

/** The deck's places along `side`, each once, and past its ends as far apart as the last two there. */
function placesOf(boxes: PaneBox[], side: 'top' | 'left') {
  const at = [...new Set(boxes.map((b) => b[side]))].sort((a, b) => a - b);
  const last = at.length - 1;
  const place = (i: number) => {
    if (i < 0) return at[0] + i * (at[1] - at[0]);
    if (i > last) return at[last] + (i - last) * (at[last] - at[last - 1]);
    return at[i];
  };
  return { count: at.length, place, indexOf: (b: PaneBox) => at.indexOf(b[side]) };
}

/**
 * The panes that go round the deck's end: how far off its new place each
 * comes in, and how far off its old one the copy of it goes. The way of most
 * is the deck's, the opening pane's when it is even; the others go round.
 */
function belt(turned: Turned[]): Map<string, { by: 'x' | 'y'; comes: number; goes: number }> {
  const moves = (side: 'top' | 'left') =>
    turned.map((t) => Math.sign(t.view.box![side] - t.was.box![side]));
  const [side, by] = moves('top').some(Boolean)
    ? (['top', 'y'] as const)
    : (['left', 'x'] as const);
  const ways = moves(side);
  const opening = ways[turned.findIndex((t) => t.opens)];
  const way = Math.sign(ways.reduce((sum, w) => sum + w, 0)) || opening;
  const before = placesOf(
    turned.map((t) => t.was.box!),
    side,
  );
  const now = placesOf(
    turned.map((t) => t.view.box!),
    side,
  );
  // Rows that change places are not a deck turned.
  if (before.count !== now.count || now.count < 2) return new Map();
  return new Map(
    turned.flatMap(({ key, view, was }, i) => {
      if (ways[i] === 0 || ways[i] === way) return [];
      const [old, next] = [before.indexOf(was.box!), now.indexOf(view.box!)];
      const comes = now.place(old - way * now.count) - view.box![side];
      const goes = before.place(next + way * now.count) - was.box![side];
      return [[key, { by, comes, goes }] as const];
    }),
  );
}

/** The front of the deck: the pane that opens. */
const FRONT = 100_000;

/**
 * What each pane does when the focus moved among a layout's cards; null for
 * any other change. The same panes are drawn, at least one opens from its
 * card and at least one folds. `offOf` says how a pane still moving is drawn.
 */
export function refoldPanes(
  before: View,
  now: View,
  offOf: (key: string) => Off | undefined = () => undefined,
): Pick<Refold, 'panes' | 'height'> | null {
  const drawn = drawnKeys(now);
  if (drawn.length !== drawnKeys(before).length) return null;
  const turned: Turned[] = [];
  for (const [key, view] of drawn) {
    const was = before.get(key);
    if (!was?.box || was.hidden) return null;
    const [opens, folds] = [!hasOwnBox(view.pane), !hasOwnBox(was.pane)];
    // An open pane that stays open is no part of the deck.
    if (!opens || !folds) turned.push({ key, view, was, opens, folds });
  }
  const open = turned.find((p) => p.opens)?.view.box;
  const folded = turned.find((p) => p.folds)?.was.box;
  if (!open || !folded) return null;
  // The nearer the open place, the nearer the front.
  const depthOf = ({ top, left }: { top: number; left: number }) =>
    FRONT - Math.round(Math.abs(top - open.top) || Math.abs(left - open.left));
  const round = belt(turned);
  const paneOf = ({ key, view, was, opens }: Turned): RefoldPane => {
    const pane = {
      key,
      opens,
      from: startOf(was, view, offOf(key)),
      depth: opens ? FRONT : depthOf(view.box!),
      textComes: opens && was.box!.height < folded.height,
    };
    const end = round.get(key);
    if (!end) return pane;
    const off = (px: number) => ({ x: 0, y: 0, [end.by]: px });
    return {
      ...pane,
      from: { ...off(end.comes), scale: 1, opacity: drawing(view).opacity },
      leaves: { from: offOf(key) ?? startOf(was, was, undefined), ...off(end.goes) },
    };
  };
  return { height: folded.height, panes: turned.map(paneOf) };
}

const nodeOf = (container: HTMLElement | null, key: string) =>
  container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`) ?? null;

/** How a pane of a turn still running is drawn at this moment. */
function offNow(container: HTMLElement | null, key: string): Off | undefined {
  const node = nodeOf(container, key);
  const wrapper = node?.querySelector('.pane-wrapper');
  if (!node || !wrapper) return undefined;
  const { translate, scale } = getComputedStyle(node);
  const [x = 0, y = 0] = translate.split(' ').map((v) => parseFloat(v) || 0);
  const opacity = parseFloat(getComputedStyle(wrapper).opacity);
  return { x, y, scale: parseFloat(scale) || 1, opacity };
}

/** The copy of a pane that goes round the end. A page in it is left out: a copy would load it again. */
function copyOf(container: HTMLElement | null, pane: RefoldPane): Refold['copies'] {
  const node = pane.leaves ? nodeOf(container, pane.key) : null;
  if (!node) return [];
  const copy = copyPane(node, pane.key, 'pane-refold-pane');
  for (const page of copy.node.querySelectorAll('iframe')) page.remove();
  copy.node.classList.replace('pane-active', 'pane-inactive');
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
  const turn = refoldPanes(prevView, currView, (key) =>
    running ? offNow(container, key) : undefined,
  );
  if (!turn) return;
  const copies = turn.panes.flatMap((pane) => copyOf(container, pane));
  refold.current = { ...turn, copies, ...(running && { previous: running }) };
}

/** The class that keeps the panes' boxes from gliding while the panes slide. */
export const refoldClass = (refold: Refold | null) =>
  refold && !refold.cancelled ? ' pane-layout-refolding' : '';

/**
 * Every pane that turns, as tall as the one that was open: a card's box may
 * be only the strip that shows of it, and the layout's drawing comes a moment
 * before tmux resizes the pane that opens.
 */
function hold(container: HTMLElement, { panes, height: room }: Refold): Refold['held'] {
  const short = panes.flatMap(({ key, opens }) => {
    const node = nodeOf(container, key);
    if (!node || parseFloat(node.style.height) >= room) return [];
    return [{ node, height: node.style.height, opens }];
  });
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
const VARS = ['--refold-by', '--refold-to', '--refold-scale', '--refold-dim', 'z-index'];

function place(node: HTMLElement, from: Off, vars: Record<string, string | number>): void {
  const all = {
    '--refold-by': `${from.x}px ${from.y}px`,
    '--refold-scale': `${from.scale} 1`,
    '--refold-dim': from.opacity,
    ...vars,
  };
  for (const [name, value] of Object.entries(all)) node.style.setProperty(name, `${value}`);
}

/** Draws the copy of a pane that goes round the end where the pane was, behind them all. */
function drawAway(
  container: HTMLElement,
  { height }: Refold,
  { leaves }: RefoldPane,
  copy: LeavingCopy,
): void {
  const { from, x, y } = leaves!;
  drawCopy(container, copy);
  copy.node.style.minHeight = `${height}px`;
  place(copy.node, from, { '--refold-to': `${x}px ${y}px`, 'z-index': 0 });
}

/** Runs `refold` on the panes just committed; `done` runs once, when nothing moves any more. */
export function startRefold(container: HTMLElement, refold: Refold, done: () => void): void {
  const played: HTMLElement[] = [];
  const run = (el: HTMLElement | null, animation: string) => {
    if (!el) return;
    el.style.animation = animation;
    played.push(el);
  };

  const { copies } = refold;
  for (const { pane, copy } of copies) {
    drawAway(container, refold, pane, copy);
    run(copy.node, `pane-refold-away ${SLIDE} both`);
  }
  if (refold.previous) copies.push(...refold.previous.copies);
  for (const { key, from, depth, textComes } of refold.panes) {
    const node = nodeOf(container, key);
    if (!node) continue;
    place(node, from, { 'z-index': depth });
    run(node, `pane-refold-slide ${SLIDE}`);
    // Its header and terminal carry its strength: what is under them stays opaque.
    run(node.querySelector<HTMLElement>('.pane-wrapper'), `pane-refold-in ${SLIDE}`);
    if (textComes) {
      run(node.querySelector<HTMLElement>('.pane-content'), `pane-refold-text-in ${FADE}`);
    }
  }
  refold.held = hold(container, refold);

  let over = false;
  const stop = (next?: Refold) => {
    over = true;
    release(refold, true);
    clearTimeout(timer);
    if (!next) for (const { copy } of copies) copy.node.remove();
    for (const el of played) {
      if (copies.some(({ copy }) => copy.node === el)) continue;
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
    if (now.previous) {
      now.previous.stop?.(now.cancelled ? undefined : now);
      // Styled without its animations once, or the next would go on from where they were.
      containerRef.current?.getBoundingClientRect();
    }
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
    delete now.previous;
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
