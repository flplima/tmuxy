/**
 * On a phone, ctrl+h/j/k/l (from the key row or a keyboard) must never move
 * focus into a pane hidden behind the bottom drawer's "Side pane" tab or into
 * the non-keyboard left tree. Navigating between visible tiled panes still
 * works, and when the side pane is actually visible on screen (landscape, or
 * portrait on the Side pane tab) ctrl+l enters it and ctrl+h leaves it.
 */
import { afterEach, describe, it, expect } from 'vitest';
import type { TmuxOp } from '../../../../domain/commands';
import type { KeyBindings } from '../../../../domain/wire';
import {
  PHONE_DOCK_VIEW,
  PHONE_MENU_VIEW,
  PHONE_TREE_VIEW,
} from '../../../../domain/ui/phoneAreas';
import { pressKey, resetLatches, tapModifier } from '../../../../infra/dom/keyLatch';
import { recorder, startApp } from '../../../../test/app';
import { modelPane, modelUpdate, modelWindow, sidebarsOpen } from '../../../../test/model';
import { pid, wid } from '../../../../test/wire';
import { createKeyboardActor } from '../../../actors/keyboardActor';
import { selectKeyTarget } from '../../../selectors/keyboard';
import type { AppMachineContext } from '../../../types/context';

const TAB = wid('@1');
const LEFT_WIN = wid('@8');
const DOCK_WIN = wid('@9');
const MAIN_PANE = pid('%1');
const RIGHT_PANE = pid('%2');
const LEFT_PANE = pid('%8');
const DOCK_PANE = pid('%9');

const NAV_BINDINGS: KeyBindings = {
  prefix_key: 'C-a',
  repeat_time_ms: 500,
  prefix_bindings: [],
  root_bindings: [
    { key: 'C-h', command: 'tmuxy-nav-left', description: '', repeat: false },
    { key: 'C-j', command: 'tmuxy-nav-down', description: '', repeat: false },
    { key: 'C-k', command: 'tmuxy-nav-up', description: '', repeat: false },
    { key: 'C-l', command: 'tmuxy-nav-right', description: '', repeat: false },
  ],
  tables: {},
};

const tabWindow = modelWindow(TAB, 1, { name: 'one', active: true });
const leftSidebarWin = modelWindow(LEFT_WIN, 8, {
  name: '__sidebar-left',
  windowType: 'sidebar-left',
});
const dockSidebarWin = modelWindow(DOCK_WIN, 9, {
  name: '__sidebar-right',
  windowType: 'sidebar-right',
});

const singlePaneLayout = {
  activePaneId: MAIN_PANE,
  activeWindowId: TAB,
  totalWidth: 80,
  totalHeight: 24,
  windows: [tabWindow, leftSidebarWin, dockSidebarWin],
  panes: [
    modelPane(MAIN_PANE, TAB, { active: true, x: 0, y: 1, width: 80, height: 23 }),
    modelPane(LEFT_PANE, LEFT_WIN, { active: true, x: 0, y: 0, width: 30, height: 24 }),
    modelPane(DOCK_PANE, DOCK_WIN, { active: true, x: 0, y: 0, width: 40, height: 24 }),
  ],
  sidebars: sidebarsOpen({ left: true, right: true }),
  keybindings: NAV_BINDINGS,
};

const splitPaneLayout = {
  ...singlePaneLayout,
  panes: [
    modelPane(MAIN_PANE, TAB, { active: true, x: 0, y: 1, width: 39, height: 23 }),
    modelPane(RIGHT_PANE, TAB, { active: false, x: 40, y: 1, width: 40, height: 23 }),
    modelPane(LEFT_PANE, LEFT_WIN, { active: true, x: 0, y: 0, width: 30, height: 24 }),
    modelPane(DOCK_PANE, DOCK_WIN, { active: true, x: 0, y: 0, width: 40, height: 24 }),
  ],
};

const running: Array<ReturnType<typeof startApp>> = [];

afterEach(() => {
  resetLatches();
  while (running.length > 0) running.pop()?.stop();
});

function mountWithKeyboard(context: Partial<AppMachineContext>) {
  const store = recorder();
  const tmux = recorder();
  const actor = startApp({
    context,
    actors: {
      keyboardActor: createKeyboardActor(),
      tmuxStoreActor: store.logic,
      tmuxActor: tmux.logic,
    },
  });
  running.push(actor);
  const ctx = () => actor.getSnapshot().context;
  const storeOps = (): TmuxOp[] => store.ops();
  const clearOps = () => {
    store.received.length = 0;
    tmux.received.length = 0;
  };
  return { actor, ctx, storeOps, tmuxOps: tmux.ops, clearOps };
}

function pressCtrl(key: string) {
  tapModifier('ctrl');
  pressKey(key);
}

describe('phone ctrl+hjkl navigation with a hidden side pane', () => {
  it('keeps focus on the visible pane and routes typing there when the side pane is behind the drawer tab', () => {
    const { ctx, storeOps, clearOps } = mountWithKeyboard({
      ...singlePaneLayout,
      phoneLayout: true,
      phoneLandscape: false,
      phoneBottomView: PHONE_TREE_VIEW,
    });

    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(selectKeyTarget(ctx())).toBe(MAIN_PANE);
    expect(storeOps()).toEqual([]);

    pressKey('a');
    expect(storeOps()).toEqual([
      expect.objectContaining({ _tag: 'SendText', target: MAIN_PANE, text: 'a' }),
    ]);

    clearOps();
    pressCtrl('h');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(storeOps()).toEqual([]);

    pressKey('b');
    expect(storeOps()).toEqual([
      expect.objectContaining({ _tag: 'SendText', target: MAIN_PANE, text: 'b' }),
    ]);
  });

  it('also keeps focus off the side pane while the bottom drawer is on the menu tab', () => {
    const { ctx, storeOps } = mountWithKeyboard({
      ...singlePaneLayout,
      phoneLayout: true,
      phoneLandscape: false,
      phoneBottomView: PHONE_MENU_VIEW,
    });

    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(storeOps()).toEqual([]);
  });

  it('still navigates between visible tiled panes and stops at the hidden side pane edge', () => {
    const { actor, ctx, storeOps, clearOps } = mountWithKeyboard({
      ...splitPaneLayout,
      phoneLayout: true,
      phoneLandscape: false,
      phoneBottomView: PHONE_TREE_VIEW,
    });

    // From left visible pane, ctrl+l moves to the right visible pane.
    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(storeOps()).toEqual([
      expect.objectContaining({ _tag: 'Navigate', direction: 'R', script: true }),
    ]);

    // Simulate tmux moving active pane to RIGHT_PANE (at the right edge).
    clearOps();
    actor.send(
      modelUpdate(
        [
          modelPane(MAIN_PANE, TAB, { active: false, x: 0, y: 1, width: 39, height: 23 }),
          modelPane(RIGHT_PANE, TAB, { active: true, x: 40, y: 1, width: 40, height: 23 }),
          modelPane(LEFT_PANE, LEFT_WIN, { active: true, x: 0, y: 0, width: 30, height: 24 }),
          modelPane(DOCK_PANE, DOCK_WIN, { active: true, x: 0, y: 0, width: 40, height: 24 }),
        ],
        [tabWindow, leftSidebarWin, dockSidebarWin],
        { paneId: RIGHT_PANE, windowId: TAB },
      ),
    );
    clearOps();

    // At the right edge, ctrl+l does not jump into the hidden side pane.
    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(selectKeyTarget(ctx())).toBe(RIGHT_PANE);
    expect(storeOps()).toEqual([]);

    // Moving left back to the visible left pane still works, as do vertical moves.
    pressCtrl('h');
    pressCtrl('j');
    pressCtrl('k');
    expect(storeOps()).toEqual([
      expect.objectContaining({ _tag: 'Navigate', direction: 'L', script: true }),
      expect.objectContaining({ _tag: 'Navigate', direction: 'D', script: true }),
      expect.objectContaining({ _tag: 'Navigate', direction: 'U', script: true }),
    ]);
  });

  it('allows entering and leaving the side pane when it is visible on screen (dock tab or landscape)', () => {
    const { actor, ctx } = mountWithKeyboard({
      ...singlePaneLayout,
      phoneLayout: true,
      phoneLandscape: false,
      phoneBottomView: PHONE_TREE_VIEW,
    });

    // Open the Side pane tab, then tap back to the main terminal above.
    actor.send({ type: 'SET_PHONE_BOTTOM_VIEW', view: PHONE_DOCK_VIEW });
    expect(ctx().keyboardOwner).toEqual({ kind: 'right', paneId: DOCK_PANE });
    actor.send({ type: 'SELECT_PANE', paneId: MAIN_PANE });
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });

    // Now the side pane is visible: ctrl+l enters it and ctrl+h leaves it.
    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'right', paneId: DOCK_PANE });
    pressCtrl('h');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });

    // Switch bottom view back to tree, then rotate to landscape where the side pane is on screen.
    actor.send({ type: 'SET_PHONE_BOTTOM_VIEW', view: PHONE_TREE_VIEW });
    actor.send({ type: 'SET_PHONE_LAYOUT', phone: true, landscape: true });
    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'right', paneId: DOCK_PANE });

    // Rotating back to portrait while bottom view is tree releases keyboard from the now-hidden dock.
    actor.send({ type: 'SET_PHONE_LAYOUT', phone: true, landscape: false });
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(selectKeyTarget(ctx())).toBe(MAIN_PANE);
  });

  it('ignores server focus requests for hidden phone sidebars', () => {
    const { actor, ctx, tmuxOps, clearOps } = mountWithKeyboard({
      ...singlePaneLayout,
      phoneLayout: true,
      phoneLandscape: false,
      phoneBottomView: PHONE_TREE_VIEW,
    });

    const sendFocusRequest = (focusRequest: 'left' | 'right') => {
      const update = modelUpdate(singlePaneLayout.panes, singlePaneLayout.windows, {
        paneId: MAIN_PANE,
        windowId: TAB,
      });
      actor.send({
        type: 'TMUX_MODEL_UPDATE',
        model: {
          ...update.model,
          committed: { ...update.model.committed, focusRequest },
          derived: { ...update.model.derived, focusRequest },
        },
      });
    };

    clearOps();
    sendFocusRequest('right');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    expect(tmuxOps().some((op) => op._tag === 'ClearFocusRequest')).toBe(true);

    clearOps();
    sendFocusRequest('left');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
  });

  it('keeps desktop ctrl+h/l sidebar navigation unchanged', () => {
    const { ctx } = mountWithKeyboard({
      ...singlePaneLayout,
      phoneLayout: false,
      phoneLandscape: false,
    });

    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'right', paneId: DOCK_PANE });
    pressCtrl('h');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
    pressCtrl('h');
    expect(ctx().keyboardOwner).toEqual({ kind: 'left', paneId: LEFT_PANE });
    pressCtrl('l');
    expect(ctx().keyboardOwner).toEqual({ kind: 'panes' });
  });
});
