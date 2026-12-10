import { describe, it, expect } from 'vitest';
import { createActor } from 'xstate';
import { appMachine } from '../appMachine';
import { pid, wid } from '../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import { viewportActions } from '../actions/viewport';
import { viewportGlobalEvents } from '../states/viewport';
import { layoutActions } from '../actions/layout';
import { layoutGlobalEvents } from '../states/layout';
import { mountState, sendAndGetContext } from '../states/__tests__/testHarness';
import type { TmuxPane } from '../../../domain/client';

const pane = {
  tmuxId: pid('%0'),
  windowId: wid('@0'),
  x: 0,
  y: 0,
  width: 120,
  height: 30,
  active: true,
} as unknown as TmuxPane;

/** Connected, holding a 120x30 grid, animations still off. */
function connected(overrides = {}) {
  return mountState(
    { on: { ...viewportGlobalEvents, ...layoutGlobalEvents } },
    { ...viewportActions, ...layoutActions },
    {
      connected: true,
      panes: [pane],
      activeWindowId: wid('@0'),
      totalWidth: 120,
      totalHeight: 30,
      enableAnimations: false,
      lastUpdateQuiet: true,
      ...overrides,
    },
  );
}

describe('the layout-animation gate, when the client measures its size', () => {
  it('opens when the grid is already that size and quiet: nothing will resize to open it later', () => {
    const ctx = sendAndGetContext(connected(), { type: 'SET_TARGET_SIZE', cols: 120, rows: 30 });
    expect(ctx.enableAnimations).toBe(true);
  });

  it('stays shut while the grid has to be resized to the size measured', () => {
    const ctx = sendAndGetContext(connected(), { type: 'SET_TARGET_SIZE', cols: 100, rows: 30 });
    expect(ctx.enableAnimations).toBe(false);
  });

  it('stays shut when the last update moved panes', () => {
    const ctx = sendAndGetContext(connected({ lastUpdateQuiet: false }), {
      type: 'SET_TARGET_SIZE',
      cols: 120,
      rows: 30,
    });
    expect(ctx.enableAnimations).toBe(false);
  });
});

// A group's parked member sits at the top row of a window no update lists,
// with no size. Nudged under a header it has not got, it moved on the second
// update, and a session that went quiet after it kept the gate shut.
describe('the layout-animation gate, with a pane group parked', () => {
  it('opens once the grid holds the size measured: the parked member is no resize', () => {
    const TAB = wid('@0');
    const frame = () =>
      modelUpdate(
        [
          modelPane(pid('%0'), TAB, { active: true, y: 1, width: 120, height: 29 }),
          modelPane(pid('%1'), wid('@2'), { x: 0, y: 0, width: 0, height: 0 }),
        ],
        [modelWindow(TAB, 0, { active: true })],
        { paneId: pid('%0'), windowId: TAB },
      );
    const actor = createActor(appMachine).start();
    actor.send({ type: 'TMUX_CONNECTED' });
    actor.send(frame());
    actor.send(frame());
    const parked = actor.getSnapshot().context.panes.find((p) => p.tmuxId === pid('%1'));
    expect([parked?.y, parked?.height]).toEqual([0, 0]);
    expect(actor.getSnapshot().context.lastUpdateQuiet).toBe(true);
  });
});
