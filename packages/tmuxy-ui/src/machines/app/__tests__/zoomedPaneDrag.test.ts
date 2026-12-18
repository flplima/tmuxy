/**
 * A zoomed tab draws one pane, and tmux goes on listing the panes the zoom
 * hides at the boxes they had before it. A drag acts on what is drawn: while
 * its tab is zoomed, a pane has nowhere to go but the tab strip.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TmuxOp } from '../../../domain/commands';
import type { TmuxPane } from '../../../domain/client';
import type { PaneId } from '../../../domain/ids';
import { modelPane, modelWindow } from '../../../test/model';
import { recorder, startApp } from '../../../test/app';
import { pid, wid } from '../../../test/wire';
import { SWAP_DWELL_MS } from '../../drag/dragMachine';

const TAB = wid('@0');
const OTHER_TAB = wid('@1');
const LEFT = pid('%0');
const RIGHT = pid('%1');

// A 139×30 grid of 10×20 px cells, as wide as its container, under a tab strip 40 px tall.
const CELL = { charWidth: 10, charHeight: 20 };
const GRID = { totalWidth: 139, totalHeight: 30, containerWidth: 1390 };
const GRID_TOP = 40;
const STRIP = {
  strip: { left: 0, top: 0, right: 1390, bottom: 30 },
  tabs: [
    { windowId: TAB, rect: { left: 0, top: 0, right: 100, bottom: 30 } },
    { windowId: OTHER_TAB, rect: { left: 100, top: 0, right: 200, bottom: 30 } },
  ],
};

const half = (id: PaneId, x: number, active = false) =>
  modelPane(id, TAB, { x, y: 1, width: 69, height: 29, active });
const whole = (id: PaneId) =>
  modelPane(id, TAB, { x: 0, y: 1, width: 139, height: 29, active: true });

/** `%0` and `%1` side by side, each under its header row. */
const SPLIT = [half(LEFT, 0, true), half(RIGHT, 70)];
/** `%0` zoomed: `%1` keeps the right half it had. */
const LEFT_ZOOMED = [whole(LEFT), half(RIGHT, 70)];
/** `%1` zoomed: `%0`, listed first, keeps the left half it had. */
const RIGHT_ZOOMED = [half(LEFT, 0), whole(RIGHT)];

/** The app on a tab holding `panes`; `ops` is what the drag made it send. */
function app(panes: TmuxPane[], zoomed: boolean) {
  const store = recorder();
  const actor = startApp({
    actors: { tmuxStoreActor: store.logic },
    context: {
      panes,
      windows: [modelWindow(TAB, 1, { active: true, zoomed }), modelWindow(OTHER_TAB, 2)],
      activeWindowId: TAB,
      activePaneId: panes.find((p) => p.active)?.tmuxId ?? null,
      ...CELL,
      ...GRID,
    },
  });
  return { actor, ops: store.ops };
}

/** A pointer event at `x`, `y` of the grid (`y` below zero is the tab strip). */
const pointer = (type: 'mousemove' | 'mouseup', x = 0, y = 0) =>
  window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: GRID_TOP + y }));

/**
 * Press `paneId`'s header at `x`, move to `to`, rest there for the swap
 * dwell and let go: the ops the whole gesture sent.
 */
function drag(panes: TmuxPane[], zoomed: boolean, paneId: PaneId, x: number, to: [number, number]) {
  const { actor, ops } = app(panes, zoomed);
  actor.send({
    type: 'DRAG_START',
    paneId,
    startX: x,
    startY: GRID_TOP + 10,
    containerLeft: 0,
    containerTop: GRID_TOP,
    tabStrip: STRIP,
  });
  pointer('mousemove', ...to);
  vi.advanceTimersByTime(SWAP_DWELL_MS);
  pointer('mouseup');
  actor.stop();
  return ops();
}

describe('a pane dragged by its header', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('zoomed, rested where a pane the zoom hides was: nothing swaps', () => {
    expect(drag(LEFT_ZOOMED, true, LEFT, 600, [1000, 300])).toEqual([]);
  });

  it('zoomed, moved a little along its own header: it joins no hidden pane’s group', () => {
    expect(drag(RIGHT_ZOOMED, true, RIGHT, 310, [280, 10])).toEqual([]);
  });

  it('zoomed, dropped on the tab strip: it moves to that tab, or out to a tab of its own', () => {
    expect(drag(LEFT_ZOOMED, true, LEFT, 600, [150, -25])).toEqual([
      TmuxOp.JoinPane({ paneId: LEFT, windowId: OTHER_TAB }),
    ]);
    expect(drag(LEFT_ZOOMED, true, LEFT, 600, [800, -25])).toEqual([
      TmuxOp.BreakPane({ paneId: LEFT }),
    ]);
  });

  it('not zoomed: rested on the pane beside it they swap, and dropped on its header it joins it', () => {
    expect(drag(SPLIT, false, LEFT, 300, [1000, 300])).toEqual([
      TmuxOp.Swap({ sourcePaneId: LEFT, targetPaneId: RIGHT, keepFocus: true }),
    ]);
    expect(drag(SPLIT, false, LEFT, 300, [1000, 10])).toEqual([
      TmuxOp.GroupJoin({ paneId: LEFT, anchorPaneId: RIGHT, index: 0 }),
    ]);
  });
});
