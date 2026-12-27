import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyPane, foldedBox, liveLeaves, startLeave, type LeaveAnim } from '../paneLeave';
import {
  detectPaneLifecycle,
  type EnterAnim,
  type RenderedPaneView,
  type ShiftAnim,
} from '../PaneLayoutMorph';
import type { PaneBox } from '../../domain/paneGeometry';
import type { TmuxPane } from '../../domain/client';

const box = (left: number, top: number, width: number, height: number): PaneBox => ({
  left,
  top,
  width,
  height,
});

describe('where a closed pane folds to', () => {
  it('is its right edge when the pane left grows from its left', () => {
    const dead = box(400, 0, 400, 600);
    expect(foldedBox(dead, [box(0, 0, 800, 600)])).toEqual(box(800, 0, 0, 600));
  });

  it('is its left edge when the pane left grows from its right', () => {
    const dead = box(0, 0, 400, 600);
    expect(foldedBox(dead, [box(0, 0, 800, 600)])).toEqual(box(0, 0, 0, 600));
  });

  it('is its bottom edge, or its top one, for panes stacked one over the other', () => {
    expect(foldedBox(box(0, 300, 800, 300), [box(0, 0, 800, 600)])).toEqual(box(0, 600, 800, 0));
    expect(foldedBox(box(0, 0, 800, 300), [box(0, 0, 800, 600)])).toEqual(box(0, 0, 800, 0));
  });

  it('is where it is when no pane takes its room', () => {
    const dead = box(400, 0, 400, 600);
    expect(foldedBox(dead, [box(0, 0, 400, 600)])).toEqual(dead);
  });
});

/** A drawn pane as PaneLayout draws one, with a terminal and a hidden live screen. */
function paneNode(id: string, b: PaneBox) {
  const node = document.createElement('div');
  node.className = 'pane-layout-item pane-active pane-shifting';
  node.dataset.paneId = id;
  node.dataset.paneKey = id;
  Object.assign(node.style, {
    position: 'absolute',
    left: `${b.left}px`,
    top: `${b.top}px`,
    width: `${b.width}px`,
    height: `${b.height}px`,
  });
  node.innerHTML = `<div class="pane-wrapper" data-pane-id="${id}"><div class="pane-scroll-container"><pre data-testid="scrollback-terminal">$ ls</pre><div hidden class="pane-live-screen">live</div></div></div>`;
  return node;
}

describe('the copy of a closed pane', () => {
  it('is a still copy where the pane was drawn, naming no live pane', () => {
    const node = paneNode('%1', box(400, 0, 400, 600));
    const { node: copy, from } = copyPane(node, '%1');
    expect(from).toEqual(box(400, 0, 400, 600));
    expect(copy.classList.contains('pane-leaving')).toBe(true);
    expect(copy.classList.contains('pane-shifting')).toBe(false);
    expect(copy.dataset.leavingPane).toBe('%1');
    expect(copy.inert).toBe(true);
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    expect(copy.querySelector('[data-pane-id], [data-pane-key], [data-testid]')).toBeNull();
    expect(copy.hasAttribute('data-pane-id')).toBe(false);
    expect(copy.querySelector('.pane-live-screen')).toBeNull();
    expect(copy.textContent).toBe('$ ls');
  });

  it('keeps the chrome as drawn then, where the stylesheet alone would not (a hover, say)', () => {
    const node = paneNode('%1', box(0, 0, 400, 600));
    // `.pane-shifting` stands for the hover: the copy has neither.
    const sheet = document.createElement('style');
    sheet.textContent =
      '.pane-wrapper { opacity: 0.7; } .pane-shifting .pane-wrapper { opacity: 1; }';
    document.body.append(sheet, node);
    const { node: copy } = copyPane(node, '%1');
    document.body.append(copy);
    const wrapper = copy.querySelector<HTMLElement>('.pane-wrapper')!;
    expect(getComputedStyle(wrapper).opacity).toBe('1');
    expect(wrapper.style.animation).toContain('none');
    expect(copy.querySelector('pre')!.getAttribute('style')).toBeNull();
    for (const el of [sheet, node, copy]) el.remove();
  });
});

describe('a leave', () => {
  afterEach(() => vi.useRealTimers());

  it('draws the copy at its start, sets it folding, and goes when its clock runs out', () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    const copy = copyPane(paneNode('%1', box(400, 0, 400, 600)), '%1');
    copy.node.style.setProperty('--transition-pane-leave', '150ms ease');
    const done = vi.fn();
    startLeave(container, copy, box(800, 0, 0, 600), 200, done);
    expect(container.contains(copy.node)).toBe(true);
    expect(copy.node.style.left).toBe('800px');
    expect(copy.node.style.width).toBe('0px');
    expect(copy.node.style.opacity).toBe('0');
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('fades where it is when the fold has no clock (reduced motion)', () => {
    const copy = copyPane(paneNode('%1', box(400, 0, 400, 600)), '%1');
    copy.node.style.setProperty('--transition-pane-leave', '0ms linear');
    startLeave(document.createElement('div'), copy, box(800, 0, 0, 600), 200, vi.fn())();
    expect(copy.node.style.left).toBe('400px');
    expect(copy.node.style.width).toBe('400px');
    expect(copy.node.style.opacity).toBe('0');
  });

  it('never ends once stopped', () => {
    vi.useFakeTimers();
    const copy = copyPane(paneNode('%1', box(400, 0, 400, 600)), '%1');
    const done = vi.fn();
    const stop = startLeave(document.createElement('div'), copy, box(800, 0, 0, 600), 200, done);
    stop();
    vi.advanceTimersByTime(1000);
    expect(done).not.toHaveBeenCalled();
  });
});

const pane = (tmuxId: string) => ({ tmuxId }) as TmuxPane;
const LEFT = box(0, 0, 400, 600);
const RIGHT = box(400, 0, 400, 600);
const WHOLE = box(0, 0, 800, 600);

const view = (entries: [string, PaneBox][]) =>
  new Map<string, RenderedPaneView>(
    entries.map(([id, b]) => [id, { pane: pane(id), hidden: false, box: b }]),
  );

/** The lifecycle refs of one PaneLayout, over a container drawing `drawn`. */
function layout(drawn: [string, PaneBox][]) {
  const container = document.createElement('div');
  for (const [id, b] of drawn) container.appendChild(paneNode(id, b));
  const refs = {
    enterAnimsRef: { current: new Map<string, EnterAnim>() },
    shiftAnimsRef: { current: new Map<string, ShiftAnim>() },
    leavingRef: { current: new Map<string, LeaveAnim>() },
    prevAllPaneIdsRef: { current: new Set(drawn.map(([id]) => id)) },
  };
  const detect = (
    prev: Map<string, RenderedPaneView>,
    curr: Map<string, RenderedPaneView>,
    lifecycleEnabled = true,
  ) =>
    detectPaneLifecycle({
      layoutRef: { current: container },
      lifecycleEnabled,
      prevView: prev,
      currView: curr,
      zoomedPaneId: null,
      prevZoomedRef: { current: null },
      zoomExpandRef: { current: null },
      container,
      paneKeyOverrides: {},
      allPanes: [...curr.values()].map((v) => v.pane),
      draggedPaneId: null,
      groupSwitchPanes: null,
      holdShifts: false,
      ...refs,
    });
  return { ...refs, detect };
}

const TWO = view([
  ['%0', LEFT],
  ['%1', RIGHT],
]);
const ONE = view([['%0', WHOLE]]);

describe('the pane lifecycle, on a close', () => {
  it('copies the closed pane, folds it away from the pane left, and grows that one on its clock', () => {
    const l = layout([
      ['%0', LEFT],
      ['%1', RIGHT],
    ]);
    l.detect(TWO, ONE);
    const leave = l.leavingRef.current.get('%1')!;
    expect(leave.copy?.node.classList.contains('pane-leaving')).toBe(true);
    expect(leave.to).toEqual(box(800, 0, 0, 600));
    expect(l.shiftAnimsRef.current.has('%0')).toBe(true);
    expect(liveLeaves(l.leavingRef.current)).toBe(1);
  });

  it('cancels the copy when the pane comes back (a kill rolled back)', () => {
    const l = layout([
      ['%0', LEFT],
      ['%1', RIGHT],
    ]);
    l.detect(TWO, ONE);
    l.leavingRef.current.get('%1')!.started = true;
    l.detect(ONE, TWO);
    expect(l.leavingRef.current.get('%1')!.cancelled).toBe(true);
    expect(l.enterAnimsRef.current.has('%1')).toBe(false);
  });

  it('cancels a folding copy on any new layout, and keeps it while the layout holds', () => {
    const l = layout([
      ['%0', LEFT],
      ['%1', RIGHT],
    ]);
    l.detect(TWO, ONE);
    const leave = l.leavingRef.current.get('%1')!;
    leave.started = true;
    l.detect(ONE, view([['%0', WHOLE]]));
    expect(leave.cancelled).toBeUndefined();
    l.detect(ONE, view([['%0', box(0, 0, 800, 300)]]));
    expect(leave.cancelled).toBe(true);
    expect(liveLeaves(l.leavingRef.current)).toBe(0);
  });

  it('turns a folding copy in a stack toward the room the same panes take when laid out again', () => {
    const l = layout([
      ['%0', LEFT],
      ['%1', RIGHT],
    ]);
    // A stack's card, folded at the top, there before and after.
    const card = (): [string, RenderedPaneView] => [
      '%9',
      {
        pane: { ...pane('%9'), look: { box: { x: 0, y: 0, width: 80, height: 1 } } } as TmuxPane,
        hidden: false,
        box: box(0, 0, 800, 0),
      },
    ];
    const kept = new Map([...view([['%0', LEFT]]), card()]);
    l.detect(new Map([...TWO, card()]), kept);
    const leave = l.leavingRef.current.get('%1')!;
    expect(leave.to).toEqual(RIGHT);
    leave.started = true;
    l.detect(kept, new Map([...ONE, card()]));
    expect(leave.cancelled).toBeUndefined();
    expect(leave.to).toEqual(box(800, 0, 0, 600));
  });

  it('cancels every copy when the lifecycle stops (a drag, a tab switch, animations off)', () => {
    const l = layout([
      ['%0', LEFT],
      ['%1', RIGHT],
    ]);
    l.detect(TWO, ONE);
    l.detect(ONE, ONE, false);
    expect(l.leavingRef.current.get('%1')!.cancelled).toBe(true);
  });

  it('copies nothing for a pane that goes as soon as it came', () => {
    const l = layout([['%0', WHOLE]]);
    l.prevAllPaneIdsRef.current = new Set(['%0']);
    l.detect(ONE, TWO);
    expect(l.enterAnimsRef.current.has('%1')).toBe(true);
    l.detect(TWO, ONE);
    expect(l.leavingRef.current.size).toBe(0);
  });
});
