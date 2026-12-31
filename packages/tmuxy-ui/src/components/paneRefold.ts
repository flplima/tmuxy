/**
 * The focus moving in a layout with cards (a stack): one pane opens from its
 * card while the one that was open folds into one. The deck is put in its new
 * order at once, and every pane glides, whole, from where it was to where it
 * is now: the pane that opens is in front from the first frame, the one the
 * focus left behind the cards it goes back past.
 *
 * Each pane is one element all along, no copy of it and none sent off an
 * edge. While they move every pane is a whole card, as tall as the open one
 * and opaque; its width is scaled from the card it was, so nothing in it is
 * laid out again on the way. A turn that starts before the last one is over
 * takes each pane from where it is drawn.
 *
 * All of it runs on `--transition-pane-refold`; the text of a pane tmux had
 * at one line comes in on `--transition-pane-refold-fade`, all that runs under
 * reduced motion. The keyframes are in styles/pane-look.css.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { hasOwnBox } from '../domain/paneLook';
import { cssDurationMs } from '../infra/dom/cssTiming';
import { liveLeaves, type LeaveAnim } from './paneLeave';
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
  /** Its place from back to front, all through the turn. */
  depth: number;
  /** Its text was not there to be seen: tmux had the pane at one line. */
  textComes: boolean;
}

export interface Refold {
  panes: RefoldPane[];
  /** How tall every pane is while they move: as the open one. */
  height: number;
  /** Panes held that tall; one that opens, until tmux makes it so. */
  held?: { node: HTMLElement; height: string; opens: boolean }[];
  /** The one it takes over from, still running. */
  previous?: Refold;
  cancelled?: boolean;
  /** Set once it runs: ends it. */
  stop?: () => void;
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
  const turned = [];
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
  return {
    height: folded.height,
    panes: turned.map(({ key, view, was, opens }) => ({
      key,
      opens,
      from: startOf(was, view, offOf(key)),
      depth: opens ? FRONT : depthOf(view.box!),
      textComes: opens && was.box!.height < folded.height,
    })),
  };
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
  if (turn) refold.current = { ...turn, ...(running && { previous: running }) };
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
const VARS = ['--refold-by', '--refold-scale', '--refold-dim', 'z-index'];

/** Runs `refold` on the panes just committed; `done` runs once, when nothing moves any more. */
export function startRefold(container: HTMLElement, refold: Refold, done: () => void): void {
  const played: HTMLElement[] = [];
  const run = (el: HTMLElement | null, animation: string) => {
    if (!el) return;
    el.style.animation = animation;
    played.push(el);
  };

  for (const { key, from, depth, textComes } of refold.panes) {
    const node = nodeOf(container, key);
    if (!node) continue;
    const vars = {
      '--refold-by': `${from.x}px ${from.y}px`,
      '--refold-scale': `${from.scale} 1`,
      '--refold-dim': from.opacity,
      'z-index': depth,
    };
    for (const [name, value] of Object.entries(vars)) node.style.setProperty(name, `${value}`);
    run(node, `pane-refold-slide ${SLIDE}`);
    // Its header and terminal carry its strength: what is under them stays opaque.
    run(node.querySelector<HTMLElement>('.pane-wrapper'), `pane-refold-in ${SLIDE}`);
    if (textComes) {
      run(node.querySelector<HTMLElement>('.pane-content'), `pane-refold-text-in ${FADE}`);
    }
  }
  refold.held = hold(container, refold);

  let over = false;
  const stop = () => {
    over = true;
    release(refold, true);
    clearTimeout(timer);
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
    if (now.previous) {
      now.previous.stop?.();
      delete now.previous;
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
