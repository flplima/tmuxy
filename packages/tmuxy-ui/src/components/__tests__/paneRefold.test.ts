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

/** Cards %1 and %2 over the open %3, then the focus on %2: %3 goes to the back. */
const BEFORE = stack(view('%1', 0, 24, true), view('%2', 24, 24, true), view('%3', 48, 600, false));
const AFTER = stack(view('%3', 0, 24, true), view('%1', 24, 24, true), view('%2', 48, 600, false));

/** A card, against its open box: 20px in on each side. */
const AS_CARD = { x: 0, scale: 0.95, opacity: 0.8 };
const AS_OPEN = { x: 0, scale: 800 / 760, opacity: 1 };

describe('what a change of focus does in a layout with cards', () => {
  it('is every pane gliding from where it was, the one that opens in front, the one left at the back', () => {
    expect(refoldPanes(BEFORE, AFTER)).toEqual({
      height: 600,
      panes: [
        {
          key: '%3',
          opens: false,
          from: { ...AS_OPEN, y: 48 },
          depth: 99952,
          textComes: false,
        },
        {
          key: '%1',
          opens: false,
          from: { x: 0, y: -24, scale: 1, opacity: 0.8 },
          depth: 99976,
          textComes: false,
        },
        { key: '%2', opens: true, from: { ...AS_CARD, y: -24 }, depth: 100000, textComes: true },
      ],
    });
  });

  it('brings the card at the back over all the others when that one opens', () => {
    const { panes } = refoldPanes(AFTER, BEFORE)!;
    expect(panes.map(({ key, from, depth }) => [key, from.y, depth])).toEqual([
      ['%1', 24, 99952],
      ['%2', 24, 99976],
      ['%3', -48, 100000],
    ]);
  });

  it('has the order it ends in from the start, however many cards there are and whichever opens', () => {
    const ids = ['%1', '%2', '%3', '%4', '%5'];
    const at = (order: string[]) =>
      stack(...order.map((id, i) => view(id, i * 12, 600, i < order.length - 1)));
    for (let opens = 0; opens < 4; opens++) {
      const order = [...ids.slice(opens + 1), ...ids.slice(0, opens + 1)];
      const { panes } = refoldPanes(at(ids), at(order))!;
      const front = [...panes].sort((a, b) => a.depth - b.depth).map(({ key }) => key);
      expect(front).toEqual(order);
      // Whole already: its text is there from the first frame.
      expect(panes.some(({ textComes }) => textComes)).toBe(false);
    }
  });

  it('starts a card standing in more on one side where that card was drawn', () => {
    const half = (left: number, right: number) => {
      const card = view('%1', 0, 24, true);
      card.pane = {
        ...card.pane,
        look: { ...card.pane.look, inset: { left, right } },
      } as typeof card.pane;
      return card;
    };
    const { panes } = refoldPanes(
      stack(half(40, 0), view('%2', 24, 600, false)),
      stack(view('%2', 0, 24, true), view('%1', 24, 600, false)),
    )!;
    // Its centre is 20px right of the open pane's.
    expect(panes[1].from).toMatchObject({ x: 20, scale: 0.95 });
  });

  it('takes a pane still moving from where it is drawn', () => {
    const off = { x: 0, y: 10, scale: 0.98, opacity: 0.9 };
    const { panes } = refoldPanes(BEFORE, AFTER, (key) => (key === '%2' ? off : undefined))!;
    expect(panes[2].from).toEqual({ x: 0, y: -14, scale: 0.95 * 0.98, opacity: 0.9 });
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
    node.innerHTML = `<div class="pane-wrapper">${key}<div class="pane-content"></div></div>`;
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
  const scale = (el: HTMLElement) => el.style.getPropertyValue('--refold-scale');
  const runs = (el: HTMLElement) =>
    [...el.style.animation.matchAll(/(?<!--transition-)pane-refold-([\w-]+)/g)].map((m) => m[1]);
  const text = (el: HTMLElement) => runs(el.querySelector<HTMLElement>('.pane-content')!);

  it('glides every pane, itself and whole, and leaves nothing behind', () => {
    detect();
    commit(AFTER);
    const done = vi.fn();
    startRefold(container, refold.current!, done);

    const [folds, cards, opens] = [node('%3'), node('%1'), node('%2')];
    expect([folds, cards, opens].map((el) => [by(el), el.style.zIndex, text(el)])).toEqual([
      ['0px 48px', '99952', []],
      ['0px -24px', '99976', []],
      ['0px -24px', '100000', ['text-in']],
    ]);
    expect(scale(opens)).toBe('0.95 1');
    for (const el of [folds, cards, opens]) {
      expect(runs(el)).toEqual(['slide']);
      expect(runs(el.querySelector<HTMLElement>('.pane-wrapper')!)).toEqual(['in']);
    }
    // Every pane is as tall as the open one, however little of it a card shows.
    for (const el of [folds, cards]) expect(el.style.minHeight).toBe('600px');
    // Each is drawn once: no copy.
    expect(container.children).toHaveLength(3);

    vi.runAllTimers();
    expect(done).toHaveBeenCalledTimes(1);
    for (const el of [folds, cards, opens]) {
      const { animation, minHeight, zIndex } = el.style;
      expect([animation, minHeight, zIndex, by(el), scale(el), text(el)]).toEqual([
        ...['', '', '', '', ''],
        [],
      ]);
    }
  });

  it('holds the pane that opens as tall as the one that folded, while tmux has it at one line', () => {
    detect();
    commit(AFTER);
    node('%2').style.height = '48px';
    startRefold(container, refold.current!, vi.fn());
    expect(node('%2').style.minHeight).toBe('600px');
    refold.current!.stop!();
    expect(node('%2').style.minHeight).toBe('');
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

  it('takes over from the one running, each pane from where it is drawn, when the focus moves on', () => {
    detect();
    commit(AFTER);
    const first = refold.current!;
    startRefold(container, first, vi.fn());
    const real = window.getComputedStyle;
    const drawn = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const styles = real(el, pseudo);
      return el === node('%2')
        ? Object.assign(Object.create(styles), { translate: '0px -10px', scale: '0.98 1' })
        : styles;
    });
    detect(true, AFTER, BEFORE);
    drawn.mockRestore();
    expect(refold.current).not.toBe(first);
    expect(refold.current!.previous).toBe(first);
    const { from } = refold.current!.panes.find(({ key }) => key === '%2')!;
    expect(from.y).toBe(14);
    expect(from.scale).toBeCloseTo((0.98 * 800) / 760);
  });
});
