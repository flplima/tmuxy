import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TmuxPane } from '../../domain/client';
import type { PaneBox } from '../../domain/paneGeometry';
import type { RenderedPaneView } from '../PaneLayoutMorph';
import { detectRefold, refoldClass, refoldPanes, startRefold, type Refold } from '../paneRefold';

/** A pane drawn at `top`, `height` tall; a card has a box of its own. */
const view = (id: string, top: number, height: number, card: boolean): RenderedPaneView => ({
  pane: {
    tmuxId: id,
    look: card
      ? { box: { x: 0, y: 0, width: 80, height: 1 }, inset: { left: 20, right: 20 }, opacity: 0.8 }
      : undefined,
  } as unknown as TmuxPane,
  hidden: false,
  box: { left: 0, top, width: 800, height } as PaneBox,
});

const stack = (...panes: RenderedPaneView[]) =>
  new Map(panes.map((p) => [p.pane.tmuxId as string, p]));

/** Cards %1 and %2 over the open %3, then the focus on %1: the deck turned by one. */
const BEFORE = stack(view('%1', 0, 24, true), view('%2', 24, 24, true), view('%3', 48, 600, false));
const AFTER = stack(view('%2', 0, 24, true), view('%3', 24, 24, true), view('%1', 48, 600, false));

/** The card of `view`, against its open box: 20px in on each side. */
const CARD = { scale: 0.95, shift: 0, opacity: 0.8 };

describe('what a change of focus does in a layout with cards', () => {
  it('is one pane opening, one folding off the far edge into the last card, and the other cards moving', () => {
    expect(refoldPanes(BEFORE, AFTER)).toEqual([
      { key: '%2', part: 'card', back: { x: 0, y: 24 }, depth: { from: 99760, to: 99520 } },
      {
        key: '%3',
        part: 'fold',
        back: { x: 0, y: 24 },
        round: { x: 0, y: 600 },
        card: CARD,
        depth: { from: 99519, to: 99999, most: 99760 },
      },
      {
        key: '%1',
        part: 'open',
        back: { x: 0, y: -48 },
        card: CARD,
        depth: { from: 99520, to: 100000 },
      },
    ]);
  });

  it('is the same turn undone the other way: the last card opens, in from the far edge', () => {
    expect(refoldPanes(AFTER, BEFORE)).toEqual([
      {
        key: '%1',
        part: 'fold',
        back: { x: 0, y: 48 },
        card: CARD,
        depth: { from: 100000, to: 99520 },
      },
      { key: '%2', part: 'card', back: { x: 0, y: -24 }, depth: { from: 99520, to: 99760 } },
      {
        key: '%3',
        part: 'open',
        back: { x: 0, y: -24 },
        round: { x: 0, y: 600 },
        card: CARD,
        depth: { from: 99999, to: 99519, most: 99760 },
      },
    ]);
  });

  it('has any two panes change places where they meet, however many there are and whichever opens', () => {
    const ids = ['%1', '%2', '%3', '%4', '%5'];
    const at = (order: string[]) =>
      stack(...order.map((id, i) => view(id, i * 12, 600, i < order.length - 1)));
    const before = at(ids);
    for (let opens = 0; opens < 4; opens++) {
      const now = at([...ids.slice(opens + 1), ...ids.slice(0, opens + 1)]);
      const panes = refoldPanes(before, now)!;
      const depth = (id: string, p: number) => {
        const { from, to, most = Infinity } = panes.find(({ key }) => key === id)!.depth!;
        return Math.min(from + (to - from) * p, most);
      };
      const top = (id: string, p: number) => {
        const [from, to] = [before, now].map((v) => v.get(id)!.box!.top);
        return from + (to - from) * p;
      };
      const round = panes.find((p) => p.round)!;
      const [through] = panes.filter((p) => p.part !== 'card' && !p.round);
      const slide = panes.filter((p) => !p.round).map(({ key }) => key);
      // Where the card of the pane that goes round lies all along.
      const lies = (round.part === 'fold' ? now : before).get(round.key)!.box!.top;
      for (let p = 0.005; p < 1; p += 0.01) {
        for (const a of slide) {
          for (const b of slide) {
            if (Math.abs(top(a, p) - top(b, p)) < 0.1) continue;
            expect(depth(a, p) > depth(b, p)).toBe(top(a, p) > top(b, p));
          }
        }
        // It is seen once the one that slides over it is past it, then in its order among the rest.
        expect(depth(round.key, p)).toBeLessThan(depth(through.key, p));
        if (top(through.key, p) < lies + 0.2) continue;
        for (const card of slide) {
          if (Math.abs(top(card, p) - lies) < 0.1) continue;
          expect(depth(card, p) > depth(round.key, p)).toBe(top(card, p) > lies);
        }
      }
    }
  });

  it('sends the pane that folds off the edge away from the card that opens, with two panes too', () => {
    const upper = stack(view('%1', 0, 600, false), view('%2', 600, 24, true));
    const lower = stack(view('%1', 0, 24, true), view('%2', 24, 600, false));
    const round = (from: typeof upper, to: typeof upper) =>
      refoldPanes(from, to)!.flatMap((p) => (p.round ? [[p.key, p.round.y]] : []));
    expect(round(upper, lower)).toEqual([['%1', -600]]);
    expect(round(lower, upper)).toEqual([['%2', 600]]);
  });

  it('is not a layout turned on or off, a card dragged, a pane added or closed', () => {
    const tiled = stack(view('%1', 0, 216, false), view('%2', 216, 216, false));
    const stacked = stack(view('%1', 0, 48, true), view('%2', 48, 384, false));
    expect(refoldPanes(tiled, stacked)).toBeNull();
    expect(refoldPanes(stacked, tiled)).toBeNull();
    const dragged = stack(
      view('%2', 0, 18, true),
      view('%1', 18, 30, true),
      view('%3', 48, 600, false),
    );
    expect(refoldPanes(BEFORE, dragged)).toBeNull();
    const closed = new Map([...AFTER].slice(0, 2));
    expect(refoldPanes(BEFORE, closed)).toBeNull();
    expect(refoldPanes(closed, AFTER)).toBeNull();
  });
});

/** The pane area with `now` committed in it, as React leaves it. */
function area(now: ReadonlyMap<string, RenderedPaneView>) {
  const container = document.createElement('div');
  for (const [key, { box }] of now) {
    const node = document.createElement('div');
    node.className = 'pane-layout-item';
    node.dataset.paneId = key;
    node.dataset.paneKey = key;
    node.innerHTML = `<div class="pane-wrapper">${key}<div class="pane-content"></div><iframe></iframe></div>`;
    container.append(node);
    for (const side of ['left', 'top', 'width', 'height'] as const) {
      node.style[side] = `${box![side]}px`;
    }
  }
  document.body.append(container);
  return container;
}

describe('a refold on the page', () => {
  let container: HTMLElement;
  let refold: { current: Refold | null };
  const detect = (enabled = true, prevView = BEFORE, currView = AFTER, enters = new Map()) =>
    detectRefold({
      enabled,
      zoomedPaneId: null,
      enters,
      leaves: new Map(),
      refold,
      prevView,
      currView,
      container,
    });
  const node = (key: string) => container.querySelector<HTMLElement>(`[data-pane-key="${key}"]`)!;
  const copies = () => [...container.querySelectorAll<HTMLElement>('[data-leaving-pane]')];

  beforeEach(() => {
    vi.useFakeTimers();
    container = area(BEFORE);
    refold = { current: null };
  });
  afterEach(() => {
    vi.useRealTimers();
    container.remove();
  });

  /** React's commit of `now`. */
  const commit = (now: ReadonlyMap<string, RenderedPaneView>) => {
    for (const [key, { box }] of now) {
      node(key).style.top = `${box!.top}px`;
      node(key).style.height = `${box!.height}px`;
    }
  };

  const by = (el: HTMLElement) => el.style.getPropertyValue('--refold-by');
  const runs = (el: HTMLElement) =>
    [...el.style.animation.matchAll(/(?<!--transition-)pane-refold-([\w-]+)/g)].map((m) => m[1]);
  const text = (el: HTMLElement) => runs(el.querySelector<HTMLElement>('.pane-content')!);
  const scale = (el: HTMLElement) => el.style.getPropertyValue('--refold-scale');

  it('slides every pane whole, the one that folds off the edge, and leaves nothing behind', () => {
    detect();
    commit(AFTER);
    const done = vi.fn();
    startRefold(container, refold.current!, done);

    const [opens, cards, folds] = [node('%1'), node('%2'), node('%3')];
    expect([by(opens), runs(opens)]).toEqual(['0px -48px', ['slide', 'depth']]);
    expect([by(cards), runs(cards)]).toEqual(['0px 24px', ['slide', 'depth']]);
    // As wide as its card was, and as strong: its surface stays opaque.
    expect([scale(opens), text(opens)]).toEqual(['0.95 1', ['text-in']]);
    expect(runs(opens.querySelector<HTMLElement>('.pane-wrapper')!)).toEqual(['in']);
    // Its card is in its place, behind the pane that slides over it.
    expect([by(folds), runs(folds)]).toEqual(['0px 0px', ['slide', 'depth']]);
    // Every pane is as tall as the open one, however little of it a card shows.
    for (const el of [cards, folds]) expect(el.style.minHeight).toBe('600px');

    expect(
      copies().map((c) => [c.dataset.leavingPane, c.className.split(' ').slice(-1)[0], by(c)]),
    ).toEqual([['%3', 'pane-refold-pane', '0px 600px']]);
    expect(runs(copies()[0])).toEqual(['away', 'depth']);
    expect(container.querySelectorAll('[data-leaving-pane] iframe')).toHaveLength(0);

    vi.runAllTimers();
    expect(done).toHaveBeenCalledTimes(1);
    expect(copies()).toEqual([]);
    for (const el of [opens, cards, folds]) {
      expect([el.style.animation, by(el), scale(el), text(el)]).toEqual(['', '', '', []]);
      expect(el.style.minHeight).toBe('');
    }
  });

  it('slides the last card in from the edge as it opens, over the pane going into its card', () => {
    commit(AFTER);
    detect(true, AFTER, BEFORE);
    commit(BEFORE);
    startRefold(container, refold.current!, vi.fn());
    expect([by(node('%3')), runs(node('%3'))]).toEqual(['0px 600px', ['slide', 'depth']]);
    // Its copy is what slides into the card, so the card itself waits, undrawn.
    expect(runs(node('%1'))).toEqual(['hidden']);
    expect(copies().map((c) => [c.dataset.leavingPane, by(c), runs(c)])).toEqual([
      ['%1', '0px -48px', ['away', 'depth']],
      ['%3', '0px 0px', ['away', 'depth']],
    ]);
    // Its text goes into the card with it, at the card's strength in the end.
    expect([scale(copies()[0]), text(copies()[0])]).toEqual(['0.95 1', []]);
    expect(runs(copies()[0].querySelector<HTMLElement>('.pane-wrapper')!)).toEqual(['out']);
  });

  it('holds the pane that opens as tall as the one that folded, while tmux has it at one line', () => {
    detect();
    commit(AFTER);
    node('%1').style.height = '48px';
    startRefold(container, refold.current!, vi.fn());
    expect(node('%1').style.minHeight).toBe('600px');
    refold.current!.stop!();
    expect(node('%1').style.minHeight).toBe('');
  });

  it('is noted once however often a render runs, and ended when it may not run', () => {
    detect();
    const first = refold.current;
    expect(refoldClass(first)).toBe(' pane-layout-refolding');
    detect();
    expect(refold.current).toBe(first);
    detect(false);
    expect(refoldClass(refold.current)).toBe('');
    refold.current = null;
    detect(true, BEFORE, AFTER, new Map([['%9', {}]]));
    expect(refold.current).toBeNull();
  });

  it('takes over from the one running when the focus moves on', () => {
    detect();
    commit(AFTER);
    const first = refold.current!;
    startRefold(container, first, vi.fn());
    detect(true, AFTER, BEFORE);
    expect(refold.current).not.toBe(first);
    expect(refold.current!.previous).toBe(first);
  });
});
