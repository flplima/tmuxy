import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TmuxPane } from '../../domain/client';
import type { PaneBox } from '../../domain/paneGeometry';
import type { RenderedPaneView } from '../PaneLayoutMorph';
import { detectRefold, refoldClass, refoldPanes, startRefold, type Refold } from '../paneRefold';

/** A pane drawn at `top`, `height` tall; a card has a box of its own. */
const view = (id: string, top: number, height: number, card: boolean): RenderedPaneView => ({
  pane: {
    tmuxId: id,
    look: card ? { box: { x: 0, y: 0, width: 80, height: 1 } } : undefined,
  } as unknown as TmuxPane,
  hidden: false,
  box: { left: 0, top, width: 800, height } as PaneBox,
});

const stack = (...panes: RenderedPaneView[]) =>
  new Map(panes.map((p) => [p.pane.tmuxId as string, p]));

/** Cards %1 and %2 over the open %3, then the focus on %1. */
const BEFORE = stack(view('%1', 0, 18, true), view('%2', 18, 30, true), view('%3', 48, 600, false));
const AFTER = stack(view('%2', 0, 18, true), view('%3', 18, 30, true), view('%1', 48, 600, false));

describe('what a change of focus does in a layout with cards', () => {
  it('is one pane opening, one folding and the cards between moving, each from where it was', () => {
    expect(refoldPanes(BEFORE, AFTER)).toEqual([
      { key: '%2', part: 'card', back: { x: 0, y: 18 } },
      { key: '%3', part: 'fold', back: { x: 0, y: 30 } },
      { key: '%1', part: 'open', back: { x: 0, y: -48 } },
    ]);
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
    node.innerHTML = `<div class="pane-wrapper">${key}<iframe></iframe></div>`;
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

  it('slides what comes by a row at most, over copies of what was there, and leaves nothing behind', () => {
    detect();
    commit(AFTER);
    const done = vi.fn();
    startRefold(container, refold.current!, 24, done);

    const text = node('%1').querySelector<HTMLElement>('.pane-wrapper')!;
    expect(text.style.getPropertyValue('--refold-by')).toBe('0px -24px');
    expect(text.style.animation).toContain('pane-refold-in');
    expect(node('%1').style.animation).toBe('');
    expect(node('%3').style.getPropertyValue('--refold-by')).toBe('0px 24px');
    expect(node('%2').style.getPropertyValue('--refold-by')).toBe('0px 18px');
    expect(node('%2').style.animation).not.toContain('pane-refold-in');

    expect(
      copies().map((c) => [c.dataset.leavingPane, c.className.split(' ').slice(-1)[0]]),
    ).toEqual([
      ['%3', 'pane-refold-text'],
      ['%1', 'pane-refold-card'],
    ]);
    expect(container.querySelectorAll('[data-leaving-pane] iframe')).toHaveLength(0);

    vi.runAllTimers();
    expect(done).toHaveBeenCalledTimes(1);
    expect(copies()).toEqual([]);
    for (const el of [node('%2'), node('%3'), text]) {
      expect([el.style.animation, el.style.getPropertyValue('--refold-by')]).toEqual(['', '']);
    }
  });

  it('holds the pane that opens as tall as the one that folded, while tmux has it at one line', () => {
    detect();
    commit(AFTER);
    node('%1').style.height = '48px';
    startRefold(container, refold.current!, 24, vi.fn());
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
    startRefold(container, first, 24, vi.fn());
    detect(true, AFTER, BEFORE);
    expect(refold.current).not.toBe(first);
    expect(refold.current!.previous).toBe(first);
  });
});
