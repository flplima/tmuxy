import { describe, it, expect } from 'vitest';
import { answerGuards, heldClose, stillPending, type PendingClose } from '../closeGuard';
import { TmuxOp } from '../commands';
import { PaneId, WindowId } from '../ids';
import type { GuardEvent } from '../plugins';

const pane = (id: string, window: string, paneState: string | null, command = 'zsh') => ({
  tmuxId: PaneId.make(id),
  windowId: WindowId.make(window),
  command,
  paneState,
  paneAsk: null,
});

const model = {
  panes: [
    pane('%1', '@1', null),
    pane('%2', '@1', 'working', 'claude'),
    pane('%3', '@2', 'needs-input', 'codex'),
    pane('%4', '@2', 'working', 'make'),
    pane('%5', '@3', 'error', 'make'),
    pane('%6', '@3', 'unread'),
  ],
  focusPaneId: PaneId.make('%2'),
  activeWindowId: WindowId.make('@1'),
  typed: true,
  sessionName: 'main',
};

const NO_GUARDS: ReadonlySet<GuardEvent> = new Set();

/** What the busy panes alone hold a close for, with no plugin guarding a close. */
function busyHeld(op: TmuxOp, m: typeof model) {
  const held = heldClose(op, undefined, m, NO_GUARDS);
  return held && { scope: held.scope, busy: held.busy };
}

describe('a close held for busy panes', () => {
  it('holds the close of a pane that is working or waiting for the user', () => {
    expect(busyHeld(TmuxOp.KillPane({ paneId: PaneId.make('%2') }), model)).toEqual({
      scope: 'pane',
      busy: [{ paneId: '%2', command: 'claude', state: 'working' }],
    });
    expect(busyHeld(TmuxOp.GroupClose({ paneId: PaneId.make('%3') }), model)).toEqual({
      scope: 'pane',
      busy: [{ paneId: '%3', command: 'codex', state: 'needs-input' }],
    });
  });

  it('lets an idle pane close at once, and one that only failed or has unread output', () => {
    for (const id of ['%1', '%5', '%6']) {
      expect(busyHeld(TmuxOp.KillPane({ paneId: PaneId.make(id) }), model)).toBeNull();
    }
  });

  it('a close with no target is the active pane or tab', () => {
    expect(busyHeld(TmuxOp.KillPane({ paneId: null }), model)?.busy).toEqual([
      { paneId: '%2', command: 'claude', state: 'working' },
    ]);
    expect(busyHeld(TmuxOp.KillWindow({ windowId: null }), model)?.scope).toBe('tab');
    const idle = { ...model, focusPaneId: PaneId.make('%1') };
    expect(busyHeld(TmuxOp.KillPane({ paneId: null }), idle)).toBeNull();
  });

  it('closing a tab names every busy pane in it, and only those', () => {
    expect(busyHeld(TmuxOp.KillWindow({ windowId: WindowId.make('@2') }), model)).toEqual({
      scope: 'tab',
      busy: [
        { paneId: '%3', command: 'codex', state: 'needs-input' },
        { paneId: '%4', command: 'make', state: 'working' },
      ],
    });
    expect(busyHeld(TmuxOp.KillWindow({ windowId: WindowId.make('@3') }), model)).toBeNull();
  });

  it('an op that closes nothing is never held', () => {
    expect(busyHeld(TmuxOp.ZoomToggle({ paneId: PaneId.make('%2') }), model)).toBeNull();
  });

  const raw = (command: string) => busyHeld(TmuxOp.RawCommand({ command }), model);
  const ids = (command: string) => raw(command)?.busy.map((p) => p.paneId) ?? null;

  it('a kill the parser leaves as a string is read as far as tmux syntax is', () => {
    // Every other pane of the focused pane's tab, and every other tab.
    const fromShell = { ...model, focusPaneId: PaneId.make('%1') };
    expect(busyHeld(TmuxOp.RawCommand({ command: 'kill-pane -a' }), fromShell)?.busy).toEqual([
      { paneId: '%2', command: 'claude', state: 'working' },
    ]);
    expect(ids('kill-pane -a')).toBeNull();
    expect(ids('kill-window -a')).toEqual(['%3', '%4']);
    expect(ids('kill-window -a -t @2')).toEqual(['%2']);
    // A respawn ends the program only with -k.
    expect(ids('respawn-pane -k')).toEqual(['%2']);
    expect(ids('respawn-pane')).toBeNull();
    expect(ids('respawn-window -k -t @2')).toEqual(['%3', '%4']);
    // The session, and a target the client cannot resolve: any pane may go.
    expect(ids('kill-server')).toEqual(['%2', '%3', '%4']);
    const killSession = TmuxOp.KillSession({ name: null });
    expect(busyHeld(killSession, model)?.busy).toHaveLength(3);
    expect(ids('kill-pane -t%4')).toEqual(['%4']);
    // Another session's panes are not counted.
    expect(busyHeld(TmuxOp.KillSession({ name: 'other' }), model)).toBeNull();
    expect(ids('kill-session -t other')).toBeNull();
    expect(ids('kill-session -t main')).toEqual(['%2', '%3', '%4']);
    expect(ids('kill-session -a -t other')).toEqual(['%2', '%3', '%4']);
    expect(ids('kill-session -a')).toBeNull();
    // A target that cannot be shown to be another session is asked about:
    // an id, a prefix of this session's name, a quoted name, a name:window.
    for (const target of ['$0', 'mai', "'main'", '"other"', 'main:1', 'ma*']) {
      expect(ids(`kill-session -t ${target}`), target).toEqual(['%2', '%3', '%4']);
      expect(ids(`kill-session -a -t ${target}`), target).toEqual(['%2', '%3', '%4']);
    }
    // `=name` is exact: a prefix written that way is another session.
    expect(ids('kill-session -t =mai')).toBeNull();
    expect(ids('kill-session -t =main')).toEqual(['%2', '%3', '%4']);
    // The menu's Kill Session has its own question.
    expect(busyHeld(killSession, { ...model, typed: false })).toBeNull();
    expect(ids('kill-window -t :2')).toEqual(['%2', '%3', '%4']);
    expect(raw('kill-pane -t :.1')?.scope).toBe('several');
  });

  it('each command of a list is read, pinned or not', () => {
    expect(ids('kill-pane \\; select-layout tiled')).toEqual(['%2']);
    expect(ids('select-layout tiled ; kill-pane -t %4')).toEqual(['%4']);
    expect(ids('select-layout tiled ; display-message hi')).toBeNull();
  });
});

describe('stillPending', () => {
  const pending: PendingClose = {
    op: TmuxOp.KillWindow({ windowId: WindowId.make('@2') }),
    wire: undefined,
    scope: 'tab',
    busy: [
      { paneId: PaneId.make('%3'), command: 'codex', state: 'needs-input' },
      { paneId: PaneId.make('%4'), command: 'make', state: 'working' },
    ],
    guard: null,
    waitingOn: null,
    objections: [],
    asked: false,
  };

  it('keeps the question while what it names is busy', () => {
    expect(stillPending(pending, model.panes)).toBe(pending);
  });

  it('stops naming a pane that finished or exited, and goes once none is left', () => {
    const finished = model.panes.map((p) => (p.tmuxId === '%4' ? { ...p, paneState: null } : p));
    expect(stillPending(pending, finished)?.busy.map((p) => p.paneId)).toEqual(['%3']);
    expect(stillPending(pending, model.panes.slice(0, 2))).toBeNull();
    expect(stillPending(null, model.panes)).toBeNull();
  });
});

describe('a close a plugin guards', () => {
  const PANE_GUARD: ReadonlySet<GuardEvent> = new Set(['pane.close']);
  const idlePane = TmuxOp.KillPane({ paneId: PaneId.make('%1') });
  const objection = { plugin: 'git', guard: 'unpushed', message: '2 commits not pushed' };

  it('is held while the guards are asked, and only for the event a plugin guards', () => {
    expect(heldClose(idlePane, undefined, model, PANE_GUARD)).toMatchObject({
      scope: 'pane',
      busy: [],
      guard: { event: 'pane.close', target: '%1' },
      objections: [],
    });
    expect(heldClose(idlePane, undefined, model, NO_GUARDS)).toBeNull();
    const idleTab = TmuxOp.KillWindow({ windowId: WindowId.make('@3') });
    expect(heldClose(idleTab, undefined, model, PANE_GUARD)).toBeNull();
    expect(heldClose(idleTab, undefined, model, new Set(['tab.close']))?.guard).toEqual({
      event: 'tab.close',
      target: '@3',
    });
  });

  it('a kill of several panes asks no guard, and a binding names its pane', () => {
    const raw = (command: string) =>
      heldClose(TmuxOp.RawCommand({ command }), command, model, PANE_GUARD);
    expect(raw('kill-pane -a -t %4')?.guard).toBeNull();
    expect(raw('kill-pane -t %1')?.guard).toEqual({ event: 'pane.close', target: '%1' });
  });

  const waiting = (busy: PendingClose['busy']): PendingClose => ({
    ...heldClose(idlePane, undefined, model, PANE_GUARD)!,
    busy,
    waitingOn: 7,
  });

  it('no objection and nothing busy: the close goes ahead', () => {
    expect(answerGuards(waiting([]), 7, [])).toMatchObject({
      kind: 'close',
      pending: { waitingOn: null },
    });
  });

  it('objections and busy panes make one question', () => {
    const busy = [{ paneId: PaneId.make('%1'), command: 'vim', state: 'working' as const }];
    expect(answerGuards(waiting(busy), 7, [objection])).toMatchObject({
      kind: 'ask',
      pending: { busy, objections: [objection], waitingOn: null },
    });
    expect(answerGuards(waiting(busy), 7, [])).toMatchObject({ kind: 'ask' });
    expect(answerGuards(waiting([]), 7, [objection])).toMatchObject({ kind: 'ask' });
  });

  it('a stale answer is dropped: another call, a close answered, none held', () => {
    expect(answerGuards(waiting([]), 6, [objection])).toEqual({ kind: 'stale' });
    expect(answerGuards({ ...waiting([]), waitingOn: null }, 7, [])).toEqual({ kind: 'stale' });
    expect(answerGuards(null, 7, [objection])).toEqual({ kind: 'stale' });
  });

  it('stays while asked or objected to, and goes with the pane it was about', () => {
    expect(stillPending(waiting([]), model.panes)).not.toBeNull();
    const objected = { ...waiting([]), waitingOn: null, objections: [objection] };
    expect(stillPending(objected, model.panes)).toBe(objected);
    const gone = model.panes.filter((p) => p.tmuxId !== '%1');
    expect(stillPending(waiting([]), gone)).toBeNull();
    expect(stillPending(objected, gone)).toBeNull();
  });
});
