import { describe, it, expect } from 'vitest';
import { TmuxOp, toTmuxCommand } from '../../../../domain/commands';
import { placeholderPaneId, placeholderWindowId, type WindowId } from '../../../../domain/ids';
import type { TmuxWindow } from '../../../../domain/client';
import { recorder, startApp } from '../../../../test/app';
import { modelPane, modelWindow } from '../../../../test/model';
import { pid, wid } from '../../../../test/wire';
import type { AppMachineContext } from '../../../types/context';

/** The app over `context` and a recording store; returns what reached the store. */
function mountDispatch(context: Partial<AppMachineContext>) {
  const store = recorder();
  const actor = startApp({ context, actors: { tmuxStoreActor: store.logic } });
  const sent = () => store.received as unknown as Array<{ op: TmuxOp; wire?: string }>;
  return { actor, sent };
}

describe('dispatch while a split or new tab is still predicted', () => {
  // Right after a predicted split or new tab, the client's active pane and
  // window are placeholders tmux has never heard of.
  const predicted = {
    activePaneId: placeholderPaneId('op1'),
    activeWindowId: placeholderWindowId('op1'),
  };

  it('leaves the target to tmux rather than naming a placeholder', () => {
    const { actor, sent } = mountDispatch(predicted);
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.CyclePane({ windowId: null }) });
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.GroupAdd({ pane: null }) });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'select-pane -t :.+' });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'run-shell "x #{pane_id}"' });

    expect(sent().map((s) => s.op)).toEqual([
      TmuxOp.CyclePane({ windowId: null }),
      TmuxOp.GroupAdd({ pane: null }),
      expect.anything(),
      expect.anything(),
    ]);
    expect(sent()[2].wire).toBe('select-pane -t :.+');
    expect(sent()[3].wire).toBe('run-shell "x #{pane_id}"');
  });

  it('once tmux has confirmed them, names the client’s own active window and pane', () => {
    const { actor, sent } = mountDispatch({ activePaneId: '%3', activeWindowId: '@2' } as never);
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.CyclePane({ windowId: null }) });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'select-pane -t :.+' });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'run-shell "x #{pane_id}"' });

    expect(sent()[0].op).toEqual(TmuxOp.CyclePane({ windowId: '@2' as never }));
    expect(sent()[1].wire).toBe('select-pane -t @2.+');
    expect(sent()[2].wire).toBe('run-shell "x %3"');
  });
});

describe('a tab command, with the app’s own windows numbered among the tabs', () => {
  const FIRST = wid('@0');
  const SECOND = wid('@2');
  const first = modelWindow(FIRST, 1);
  // tmux gives a float's window and a sidebar's the next free index, as it does a tab's.
  const float = modelWindow(wid('@1'), 2, { windowType: 'float', floatParent: FIRST });
  const second = modelWindow(SECOND, 3);
  const tree = modelWindow(wid('@3'), 4, { windowType: 'sidebar-left' });
  // What the keyboard puts ahead of a binding: the window and pane in front.
  const PIN = 'select-window -t @0 \\; select-pane -t %0 \\; ';

  /** The app on tab `active` of `windows`; `toTmux` is every command line that went out. */
  function onTab(active: WindowId, windows: TmuxWindow[]) {
    const { actor, sent } = mountDispatch({
      windows,
      panes: [modelPane(pid('%0'), active, { active: true })],
      activeWindowId: active,
      activePaneId: pid('%0'),
    });
    return { actor, toTmux: () => sent().map((s) => s.wire ?? toTmuxCommand(s.op)) };
  }

  it.each([
    ['the menu’s Next Tab', { type: 'DISPATCH_OP', op: TmuxOp.SelectWindow({ target: 'next' }) }],
    [
      'the menu’s Previous Tab',
      { type: 'DISPATCH_OP', op: TmuxOp.SelectWindow({ target: 'previous' }) },
    ],
    ['next-window typed', { type: 'SEND_TMUX_COMMAND', command: 'next-window' }],
    ['Ctrl+Tab', { type: 'SEND_TMUX_COMMAND', command: `${PIN}next-window` }],
    ['Ctrl+Shift+Tab', { type: 'SEND_TMUX_COMMAND', command: `${PIN}previous-window` }],
  ] as const)('%s with one tab sends nothing, where tmux would step onto a float', (_, step) => {
    const { actor, toTmux } = onTab(FIRST, [first, float, tree]);
    actor.send(step);
    expect(toTmux()).toEqual([]);
  });

  it.each([
    ['TAB mode’s 2, past the last tab', `${PIN}select-window -t 2`],
    ['prefix 2, the float’s index', `${PIN}select-window -t :=2`],
    ['an index no window has', 'select-window -t :9'],
  ])('%s sends nothing', (_, command) => {
    const { actor, toTmux } = onTab(FIRST, [first, float, tree]);
    actor.send({ type: 'SEND_TMUX_COMMAND', command });
    expect(toTmux()).toEqual([]);
  });

  it.each([
    ['next-window steps over the float', FIRST, 'next-window', SECOND],
    ['next-window wraps from the last tab, past the sidebar', SECOND, 'next-window', FIRST],
    ['previous-window wraps from the first tab', FIRST, `${PIN}previous-window`, SECOND],
    ['TAB mode’s 2 is the second tab of the strip', FIRST, `${PIN}select-window -t 2`, SECOND],
    ['prefix 3 is the tab at tmux index 3', FIRST, `${PIN}select-window -t :=3`, SECOND],
  ])('with two tabs %s: the tab is named by its id', (_, from, command, to) => {
    const { actor, toTmux } = onTab(from, [first, float, second, tree]);
    actor.send({ type: 'SEND_TMUX_COMMAND', command });
    expect(toTmux()).toEqual([`select-window -t ${to}`]);
  });

  it('a number naming the tab in front goes out as it was written', () => {
    const { actor, toTmux } = onTab(FIRST, [first, float, tree]);
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'select-window -t :=1 \\; split-window -h' });
    expect(toTmux()).toEqual(['select-window -t :=1 \\; split-window -h']);
  });
});

describe('ctrl+h/j/k/l with the keyboard in a float', () => {
  const TAB = wid('@0');
  const FLOAT = wid('@1');
  const split = {
    windows: [
      modelWindow(TAB, 1),
      modelWindow(FLOAT, 2, { windowType: 'float', floatParent: TAB }),
    ],
    panes: [
      modelPane(pid('%0'), TAB, { y: 0, height: 11 }),
      modelPane(pid('%1'), TAB, { y: 12, height: 11, active: true }),
      modelPane(pid('%2'), FLOAT, { active: true }),
    ],
    activeWindowId: TAB,
    activePaneId: pid('%1'),
  };

  it('moves nothing in the tab behind it, and moves there once the float is gone', () => {
    const up = { type: 'SEND_TMUX_COMMAND', command: 'tmuxy-nav-up' } as const;
    const float = mountDispatch({ ...split, keyboardOwner: { kind: 'float', paneId: pid('%2') } });
    float.actor.send(up);
    float.actor.send({ type: 'SEND_TMUX_COMMAND', command: 'tmuxy-nav-left' });
    expect(float.sent()).toEqual([]);

    const tab = mountDispatch({ ...split, keyboardOwner: { kind: 'panes' } });
    tab.actor.send(up);
    expect(tab.sent()).toHaveLength(1);
  });
});
