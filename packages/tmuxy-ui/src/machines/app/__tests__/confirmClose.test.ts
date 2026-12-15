/**
 * A close that would end a pane still at work is held until the user says
 * yes (`domain/closeGuard.ts`). Every way to close ends in the dispatcher,
 * so that is where it is held: a button's event, an op, a binding's string.
 */

import { describe, it, expect } from 'vitest';
import { TmuxOp } from '../../../domain/commands';
import { PaneId, WindowId } from '../../../domain/ids';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import { recorder, startApp } from '../../../test/app';

const W1 = WindowId.make('@1');
const W2 = WindowId.make('@2');
const AGENT = PaneId.make('%1');
const SHELL = PaneId.make('%2');
const OTHER = PaneId.make('%3');

function app(context: { confirmClose?: boolean } = {}) {
  const store = recorder();
  const actor = startApp({
    actors: { tmuxStoreActor: store.logic },
    context: {
      panes: [
        modelPane(AGENT, W1, { command: 'claude', paneState: 'working', active: true }),
        modelPane(SHELL, W1),
        modelPane(OTHER, W2),
      ],
      windows: [modelWindow(W1, 1, { active: true }), modelWindow(W2, 2)],
      activePaneId: AGENT,
      activeWindowId: W1,
      ...context,
    },
  });
  const pending = () => actor.getSnapshot().context.pendingClose;
  return { actor, pending, closes: () => store.ops().map((op) => op._tag) };
}

describe('closing a pane that is working', () => {
  it('is held for an answer: Cancel keeps the pane, the confirmation closes it', () => {
    const { actor, pending, closes } = app();
    actor.send({ type: 'CLOSE_PANE', paneId: AGENT });
    expect(closes()).toEqual([]);
    expect(pending()).toMatchObject({
      scope: 'pane',
      busy: [{ paneId: AGENT, command: 'claude', state: 'working' }],
    });

    actor.send({ type: 'CANCEL_CLOSE' });
    expect(pending()).toBeNull();
    expect(closes()).toEqual([]);

    actor.send({ type: 'CLOSE_PANE', paneId: AGENT });
    actor.send({ type: 'CONFIRM_CLOSE' });
    expect(pending()).toBeNull();
    expect(closes()).toEqual(['KillPane']);
  });

  it('is held whichever way the close arrives: a binding, a tab close, the tab menu', () => {
    for (const close of [
      { type: 'SEND_TMUX_COMMAND', command: 'kill-pane' },
      { type: 'CLOSE_TAB', windowId: W1 },
      { type: 'DISPATCH_OP', op: TmuxOp.KillWindow({ windowId: null }) },
    ] as const) {
      const { actor, pending, closes } = app();
      actor.send(close);
      expect(closes(), close.type).toEqual([]);
      expect(pending()?.busy.map((p) => p.paneId)).toEqual([AGENT]);
      actor.send({ type: 'CONFIRM_CLOSE' });
      expect(closes(), close.type).toHaveLength(1);
    }
  });

  it('a confirmed binding goes out as the string it was bound to', () => {
    const store = recorder();
    const actor = startApp({
      actors: { tmuxStoreActor: store.logic },
      context: {
        panes: [modelPane(AGENT, W1, { paneState: 'needs-input', active: true })],
        windows: [modelWindow(W1, 1, { active: true })],
        activePaneId: AGENT,
        activeWindowId: W1,
      },
    });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'kill-pane -t %1' });
    actor.send({ type: 'CONFIRM_CLOSE' });
    expect(store.received.filter((e) => e.op).map((e) => e.wire)).toEqual(['kill-pane -t %1']);
  });

  it('the close keys in a float are checked against the float, not the pane behind it', () => {
    // The binding is pinned to the pane holding the keyboard, and the parser
    // drops the pin: the op names no pane. An agent working in a float over
    // an idle shell must be asked about, and an idle float over a working
    // pane must not.
    const FLOAT = PaneId.make('%9');
    const floatOver = (floatState: string | null, behindState: string | null) => {
      const store = recorder();
      const actor = startApp({
        actors: { tmuxStoreActor: store.logic },
        context: {
          panes: [
            modelPane(AGENT, W1, { paneState: behindState, active: true }),
            modelPane(FLOAT, W2, { command: 'claude', paneState: floatState }),
          ],
          windows: [modelWindow(W1, 1, { active: true }), modelWindow(W2, 2)],
          activePaneId: AGENT,
          activeWindowId: W1,
          keyboardOwner: { kind: 'float', paneId: FLOAT },
        },
      });
      actor.send({
        type: 'SEND_TMUX_COMMAND',
        command: `select-window -t ${W1} \\; select-pane -t ${FLOAT} \\; kill-pane`,
      });
      return { pending: actor.getSnapshot().context.pendingClose, sent: store.ops().length };
    };

    const busyFloat = floatOver('working', null);
    expect(busyFloat.pending?.busy.map((p) => p.paneId)).toEqual([FLOAT]);
    expect(busyFloat.sent).toBe(0);

    const idleFloat = floatOver(null, 'working');
    expect(idleFloat.pending).toBeNull();
    expect(idleFloat.sent).toBe(1);
  });

  it("the tab close keys in a float close the float's window, and are checked against it", () => {
    const FLOAT = PaneId.make('%9');
    const store = recorder();
    const actor = startApp({
      actors: { tmuxStoreActor: store.logic },
      context: {
        panes: [modelPane(AGENT, W1, { paneState: 'working', active: true }), modelPane(FLOAT, W2)],
        windows: [modelWindow(W1, 1, { active: true }), modelWindow(W2, 2)],
        activePaneId: AGENT,
        activeWindowId: W1,
        keyboardOwner: { kind: 'float', paneId: FLOAT },
      },
    });
    actor.send({
      type: 'SEND_TMUX_COMMAND',
      command: `select-window -t ${W1} \\; select-pane -t ${FLOAT} \\; kill-window`,
    });
    expect(actor.getSnapshot().context.pendingClose).toBeNull();
    expect(store.ops()).toHaveLength(1);
  });

  it('a kill the parser does not know is held too', () => {
    for (const command of ['kill-window -a -t @2', 'respawn-pane -k', 'kill-session']) {
      const { actor, pending, closes } = app();
      actor.send({ type: 'SEND_TMUX_COMMAND', command });
      expect(closes(), command).toEqual([]);
      expect(
        pending()?.busy.map((p) => p.paneId),
        command,
      ).toEqual([AGENT]);
    }
  });

  it('the question goes when the pane it names stops being busy', () => {
    const { actor, pending } = app();
    actor.send({ type: 'CLOSE_PANE', paneId: AGENT });
    expect(pending()).not.toBeNull();
    actor.send(
      modelUpdate(
        [modelPane(AGENT, W1, { command: 'claude', active: true }), modelPane(SHELL, W1)],
        [modelWindow(W1, 1, { active: true })],
        { paneId: AGENT, windowId: W1 },
      ),
    );
    expect(pending()).toBeNull();
  });

  it('an idle pane, and a tab with no busy pane, close at once', () => {
    const { actor, pending, closes } = app();
    actor.send({ type: 'CLOSE_PANE', paneId: SHELL });
    actor.send({ type: 'CLOSE_TAB', windowId: W2 });
    expect(pending()).toBeNull();
    expect(closes()).toEqual(['KillPane', 'KillWindow']);
  });

  it('with @tmuxy-confirm-close off nothing is held', () => {
    const { actor, pending, closes } = app({ confirmClose: false });
    actor.send({ type: 'CLOSE_PANE', paneId: AGENT });
    expect(pending()).toBeNull();
    expect(closes()).toEqual(['KillPane']);
  });
});

describe('closing a pane a plugin guards', () => {
  const objection = { plugin: 'git', guard: 'dirty', message: 'vim has unsaved files' };

  function guarded(guards: ReadonlyArray<'pane.close' | 'tab.close'>, confirmClose = true) {
    const store = recorder();
    const tmux = recorder();
    const actor = startApp({
      actors: { tmuxStoreActor: store.logic, tmuxActor: tmux.logic },
      context: {
        panes: [modelPane(AGENT, W1, { active: true }), modelPane(SHELL, W1)],
        windows: [modelWindow(W1, 1, { active: true })],
        activePaneId: AGENT,
        activeWindowId: W1,
        plugins: [{ name: 'git', actions: [], linkHosts: [], textLinks: false, guards }],
        confirmClose,
      },
    });
    const asked = () => tmux.received.filter((e) => e.type === 'RUN_CLOSE_GUARDS');
    const answer = (objections: unknown[], ticket = asked().slice(-1)[0]?.ticket as number) =>
      actor.send({ type: 'CLOSE_GUARDS_ANSWERED', ticket, objections } as never);
    const pending = () => actor.getSnapshot().context.pendingClose;
    return { actor, asked, answer, pending, closes: () => store.ops().map((op) => op._tag) };
  }

  it('is held while the guards are asked; no objection closes it', () => {
    const { actor, asked, answer, pending, closes } = guarded(['pane.close']);
    actor.send({ type: 'CLOSE_PANE', paneId: SHELL });
    expect(asked()).toMatchObject([{ event: 'pane.close', target: SHELL }]);
    expect(pending()).toMatchObject({ busy: [], objections: [] });
    expect(pending()?.waitingOn).not.toBeNull();
    actor.send({ type: 'CONFIRM_CLOSE' });
    expect(closes(), 'Enter waits for the answer').toEqual([]);
    answer([]);
    expect(pending()).toBeNull();
    expect(closes()).toEqual(['KillPane']);
  });

  it('an objection is the question: Escape keeps the pane, Enter closes it', () => {
    const { actor, answer, pending, closes } = guarded(['pane.close']);
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'kill-pane' });
    answer([objection]);
    expect(pending()).toMatchObject({ waitingOn: null, objections: [objection] });
    actor.send({ type: 'CANCEL_CLOSE' });
    expect(closes()).toEqual([]);

    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'kill-pane' });
    answer([objection]);
    actor.send({ type: 'CONFIRM_CLOSE' });
    expect(closes()).toEqual(['KillPane']);
  });

  it('no guard for the event, or @tmuxy-confirm-close off: no call, the close goes at once', () => {
    for (const app of [guarded(['tab.close']), guarded(['pane.close'], false)]) {
      app.actor.send({ type: 'CLOSE_PANE', paneId: SHELL });
      expect(app.asked()).toEqual([]);
      expect(app.closes()).toEqual(['KillPane']);
    }
  });

  it('a stale answer brings no question back', () => {
    const { actor, asked, answer, pending, closes } = guarded(['pane.close']);
    actor.send({ type: 'CLOSE_PANE', paneId: SHELL });
    const first = asked()[0].ticket as number;
    actor.send({ type: 'CANCEL_CLOSE' });
    answer([objection], first);
    expect(pending()).toBeNull();

    // A second close meanwhile: the first one's answer is not its answer.
    actor.send({ type: 'CLOSE_PANE', paneId: SHELL });
    answer([], first);
    expect(pending()?.waitingOn).not.toBeNull();
    expect(closes()).toEqual([]);

    // The pane exits while its guards are asked: the question goes with it.
    actor.send(
      modelUpdate(
        [modelPane(AGENT, W1, { active: true })],
        [modelWindow(W1, 1, { active: true })],
        {
          paneId: AGENT,
          windowId: W1,
        },
      ),
    );
    expect(pending()).toBeNull();
    answer([objection]);
    expect(pending()).toBeNull();
    expect(closes()).toEqual([]);
  });

  it('objections and busy panes are one question', () => {
    const { actor, answer, pending } = guarded(['tab.close']);
    actor.send(
      modelUpdate(
        [modelPane(AGENT, W1, { command: 'claude', paneState: 'working', active: true })],
        [modelWindow(W1, 1, { active: true })],
        { paneId: AGENT, windowId: W1 },
      ),
    );
    actor.send({ type: 'CLOSE_TAB', windowId: W1 });
    answer([objection]);
    expect(pending()).toMatchObject({
      scope: 'tab',
      busy: [{ paneId: AGENT, state: 'working' }],
      objections: [objection],
    });
  });
});

describe("a `confirm-before` (tmux's own prefix x) is asked in the app, never sent to tmux", () => {
  // Its prompt would open on the control client, which no key reaches, and
  // tmux would hold every later command of the app behind it.
  const PIN = `select-window -t ${W1} \\; select-pane -t ${SHELL} \\; `;
  const PREFIX_X = `${PIN}confirm-before -p "kill-pane #P? (y/n)" kill-pane`;

  function bound(context: { confirmClose?: boolean; guards?: ReadonlyArray<'pane.close'> } = {}) {
    const store = recorder();
    const tmux = recorder();
    const actor = startApp({
      actors: { tmuxStoreActor: store.logic, tmuxActor: tmux.logic },
      context: {
        panes: [modelPane(AGENT, W1, { active: true }), modelPane(SHELL, W1)],
        windows: [modelWindow(W1, 1, { active: true })],
        activePaneId: AGENT,
        activeWindowId: W1,
        confirmClose: context.confirmClose ?? true,
        plugins: context.guards
          ? [{ name: 'git', actions: [], linkHosts: [], textLinks: false, guards: context.guards }]
          : [],
      },
    });
    const wires = () => store.received.filter((e) => e.op).map((e) => e.wire as string | undefined);
    const toTmux = () => JSON.stringify([store.received, tmux.received]);
    const pending = () => actor.getSnapshot().context.pendingClose;
    return { actor, tmux, wires, toTmux, pending };
  }

  it('a close is asked about even when its pane is idle; Cancel keeps it, yes sends the pinned kill', () => {
    for (const confirmClose of [true, false]) {
      const { actor, wires, toTmux, pending } = bound({ confirmClose });
      actor.send({ type: 'SEND_TMUX_COMMAND', command: PREFIX_X });
      expect(pending()).toMatchObject({ scope: 'pane', busy: [], asked: true });
      actor.send({ type: 'CANCEL_CLOSE' });
      expect(wires()).toEqual([]);

      actor.send({ type: 'SEND_TMUX_COMMAND', command: PREFIX_X });
      actor.send({ type: 'CONFIRM_CLOSE' });
      expect(pending()).toBeNull();
      expect(wires()).toEqual([`${PIN}kill-pane`]);
      expect(toTmux()).not.toContain('confirm-before');
    }
  });

  it('the question stays through updates from tmux, and goes when its pane does', () => {
    const { actor, pending } = bound();
    actor.send({ type: 'SEND_TMUX_COMMAND', command: PREFIX_X });
    const windows = [modelWindow(W1, 1, { active: true })];
    const focus = { paneId: AGENT, windowId: W1 };
    actor.send(
      modelUpdate([modelPane(AGENT, W1, { active: true }), modelPane(SHELL, W1)], windows, focus),
    );
    expect(pending()).toMatchObject({ scope: 'pane', asked: true });
    actor.send(modelUpdate([modelPane(AGENT, W1, { active: true })], windows, focus));
    expect(pending()).toBeNull();
  });

  it("a guard's silence does not close it: the question stays for the user", () => {
    const { actor, tmux, wires, pending } = bound({ guards: ['pane.close'] });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: PREFIX_X });
    const [call] = tmux.received.filter((e) => e.type === 'RUN_CLOSE_GUARDS');
    expect(call).toMatchObject({ event: 'pane.close', target: SHELL });
    actor.send({ type: 'CLOSE_GUARDS_ANSWERED', ticket: call.ticket, objections: [] } as never);
    expect(pending()).toMatchObject({ waitingOn: null, asked: true });
    expect(wires()).toEqual([]);
    actor.send({ type: 'CONFIRM_CLOSE' });
    expect(wires()).toEqual([`${PIN}kill-pane`]);
  });

  it('any other command opens the command prompt with it filled in, and sends nothing', () => {
    const { actor, wires, toTmux } = bound();
    actor.send({
      type: 'SEND_TMUX_COMMAND',
      command: `${PIN}confirm-before -y -p "go?" "display-message hi"`,
    });
    expect(actor.getSnapshot().context.commandMode).toMatchObject({
      prompt: 'go?',
      input: 'display-message hi',
      template: null,
    });
    expect(wires()).toEqual([]);
    expect(toTmux()).not.toContain('confirm-before');
  });
});
