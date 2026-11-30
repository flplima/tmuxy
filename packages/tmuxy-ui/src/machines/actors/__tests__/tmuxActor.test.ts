import { describe, it, expect, vi } from 'vitest';
import { createActor, createMachine, type AnyActorRef } from 'xstate';
import { createTmuxActor } from '../tmuxActor';
import type { BackendCall } from '../../../domain/backendCalls';
import type { AppRuntime } from '../../../infra/runtime';
import { fakeTransport } from '../../../test/transport';

function spawnTmuxActor(runtime: AppRuntime) {
  const events: Array<{ type: string; [k: string]: unknown }> = [];
  const tmuxActor = createTmuxActor(runtime);
  const parent = createMachine({
    types: {} as { events: { type: string; [k: string]: unknown } },
    invoke: {
      id: 'tmux',
      src: 'tmuxActor',
      input: ({ self }: { self: AnyActorRef }) => ({ parent: self }),
    },
    on: {
      '*': {
        actions: ({ event }) => {
          events.push(event as { type: string; [k: string]: unknown });
        },
      },
    },
  }).provide({
    actors: { tmuxActor },
    // unused, but XState v5 requires `actions` to satisfy provided shapes
    actions: {},
  } as never);
  const actor = createActor(parent);
  actor.start();
  return { actor, events };
}

/** Resolves once `pred` holds; the test's own timeout is the only limit. */
async function waitFor(pred: () => boolean): Promise<void> {
  while (!pred()) await new Promise((r) => setTimeout(r, 5));
}

describe('tmuxActor — cancellable scrollback', () => {
  it('FETCH_SCROLLBACK_CELLS success sends COPY_MODE_CHUNK_LOADED to parent', async () => {
    const invoke = vi.fn(async ({ cmd }: BackendCall) => {
      if (cmd === 'get_scrollback_cells') {
        return {
          cells: [],
          historySize: 100,
          start: 0,
          end: 10,
          width: 80,
        };
      }
      return null;
    });
    const { runtime } = fakeTransport({ send: (call) => invoke(call) });
    const { actor, events } = spawnTmuxActor(runtime);
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_SCROLLBACK_CELLS', paneId: '%1', start: 0, end: 10 });

    await waitFor(() => events.some((e) => e.type === 'COPY_MODE_CHUNK_LOADED'));
    const chunk = events.find((e) => e.type === 'COPY_MODE_CHUNK_LOADED')!;
    expect(chunk.paneId).toBe('%1');
    expect(chunk.historySize).toBe(100);
    actor.stop();
  });

  it('interrupts the previous fetch so its result never reaches the parent', async () => {
    const calls: Array<{ start: number; end: number }> = [];
    let firstResolve: ((value: unknown) => void) | null = null;
    const invoke = vi.fn(async ({ cmd, args }: BackendCall): Promise<unknown> => {
      if (cmd !== 'get_scrollback_cells') return null;
      const a = args as { start: number; end: number; paneId: string };
      calls.push({ start: a.start, end: a.end });
      if (calls.length === 1) {
        // Answered only after the second request has gone out.
        return new Promise((resolve) => {
          firstResolve = resolve;
        });
      }
      return {
        cells: [[{ c: 'X' }]],
        historySize: 200,
        start: a.start,
        end: a.end,
        width: 80,
      };
    });

    const { runtime } = fakeTransport({ send: (call) => invoke(call) });
    const { actor, events } = spawnTmuxActor(runtime);

    actor.getSnapshot().children.tmux!.send({
      type: 'FETCH_SCROLLBACK_CELLS',
      paneId: '%1',
      start: 0,
      end: 10,
    });
    // The first fiber has started: it is in the adapter, waiting on the server.
    await waitFor(() => calls.length === 1);
    actor.getSnapshot().children.tmux!.send({
      type: 'FETCH_SCROLLBACK_CELLS',
      paneId: '%1',
      start: 50,
      end: 60,
    });

    await waitFor(() => firstResolve !== null);
    firstResolve!({
      cells: [[{ c: 'STALE' }]],
      historySize: 999,
      start: 0,
      end: 10,
      width: 80,
    });

    await waitFor(() => events.some((e) => e.type === 'COPY_MODE_CHUNK_LOADED'));

    const loaded = events.filter((e) => e.type === 'COPY_MODE_CHUNK_LOADED');
    expect(loaded).toHaveLength(1);
    expect(loaded[0].historySize).toBe(200);
    expect(loaded[0].start).toBe(50);
    actor.stop();
  });

  it('different paneId fetches do NOT interrupt each other', async () => {
    const invoke = vi.fn(async ({ cmd, args }: BackendCall): Promise<unknown> => {
      if (cmd !== 'get_scrollback_cells') return null;
      const a = args as { paneId: string; start: number; end: number };
      return {
        cells: [],
        historySize: a.paneId === '%1' ? 100 : 200,
        start: a.start,
        end: a.end,
        width: 80,
      };
    });
    const { runtime } = fakeTransport({ send: (call) => invoke(call) });
    const { actor, events } = spawnTmuxActor(runtime);

    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_SCROLLBACK_CELLS', paneId: '%1', start: 0, end: 10 });
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_SCROLLBACK_CELLS', paneId: '%2', start: 0, end: 10 });

    await waitFor(() => events.filter((e) => e.type === 'COPY_MODE_CHUNK_LOADED').length === 2);
    const loaded = events.filter((e) => e.type === 'COPY_MODE_CHUNK_LOADED');
    const paneIds = new Set(loaded.map((e) => e.paneId));
    expect(paneIds).toEqual(new Set(['%1', '%2']));
    actor.stop();
  });

  it('fetch failure tells the parent the chunk failed, never a TMUX_ERROR', async () => {
    // `%1` is gone; `%2` answers. The failure is sent first, and what it did
    // or did not send the parent is read once the second fetch — which it
    // does not interrupt, being another pane's — has landed behind it.
    const invoke = vi.fn(async ({ cmd, args }: BackendCall): Promise<unknown> => {
      if (cmd !== 'get_scrollback_cells') return null;
      const a = args as { paneId: string; start: number; end: number };
      if (a.paneId === '%1') throw { error: 'pane gone', kind: 'tmux' };
      return { cells: [], historySize: 100, start: a.start, end: a.end, width: 80 };
    });
    const { runtime } = fakeTransport({ send: (call) => invoke(call) });
    const { actor, events } = spawnTmuxActor(runtime);
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_SCROLLBACK_CELLS', paneId: '%1', start: 0, end: 10 });
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_SCROLLBACK_CELLS', paneId: '%2', start: 0, end: 10 });
    await waitFor(() => events.some((e) => e.type === 'COPY_MODE_CHUNK_LOADED'));

    const tmuxErrors = events.filter((e) => e.type === 'TMUX_ERROR');
    const chunks = events.filter((e) => e.type === 'COPY_MODE_CHUNK_LOADED');
    const failed = events.filter((e) => e.type === 'COPY_MODE_CHUNK_FAILED');
    expect(tmuxErrors).toHaveLength(0);
    expect(chunks.map((e) => e.paneId)).toEqual(['%2']);
    expect(failed.map((e) => e.paneId)).toEqual(['%1']);
    actor.stop();
  });
});

describe('tmuxActor — taking the offer of the user’s own tmux', () => {
  const take = { type: 'TAKE_OWN_TMUX_OFFER', serverId: 'my-tmux', session: 'work' } as const;
  const verdicts = (events: Array<{ type: string }>) =>
    events.filter((e) => e.type === 'OWN_TMUX_OFFER_TAKEN');

  it('connects, and only then closes the offer on the host and tells the parent', async () => {
    const transport = fakeTransport();
    const { actor, events } = spawnTmuxActor(transport.runtime);
    actor.getSnapshot().children.tmux!.send(take);
    await waitFor(() => transport.invocations.length === 2);
    expect(transport.invocations).toEqual([
      { cmd: 'connect_server', args: { id: 'my-tmux', session: 'work' } },
      { cmd: 'close_own_tmux_offer', args: {} },
    ]);
    expect(verdicts(events)).toEqual([{ type: 'OWN_TMUX_OFFER_TAKEN', taken: true }]);
    actor.stop();
  });

  // That server has gone since the offer was made: the host knows no such
  // server, and an offer that was never taken must stay open.
  it('a connect the host refuses closes nothing, and the parent hears it was not taken', async () => {
    const transport = fakeTransport({
      send: async () => {
        throw { error: "unknown server 'my-tmux'", kind: 'invalid' };
      },
    });
    const { actor, events } = spawnTmuxActor(transport.runtime);
    actor.getSnapshot().children.tmux!.send(take);
    await waitFor(() => verdicts(events).length > 0);
    expect(verdicts(events)).toEqual([{ type: 'OWN_TMUX_OFFER_TAKEN', taken: false }]);
    expect(transport.invocations.map((call) => call.cmd)).toEqual(['connect_server']);
    expect(events.some((e) => e.type === 'TMUX_ERROR')).toBe(true);
    actor.stop();
  });
});

describe('tmuxActor — the shell prompts', () => {
  it('FETCH_PROMPT_MARKS answers with the rows, and carries the jump that asked', async () => {
    const { runtime } = fakeTransport({
      send: async ({ cmd }) =>
        cmd === 'get_prompt_marks' ? { historySize: 100, prompts: [40, 80] } : null,
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'FETCH_PROMPT_MARKS', paneId: '%1', jump: 'previous' });

    await waitFor(() => events.some((e) => e.type === 'PROMPT_MARKS_LOADED'));
    expect(events.find((e) => e.type === 'PROMPT_MARKS_LOADED')).toEqual({
      type: 'PROMPT_MARKS_LOADED',
      paneId: '%1',
      historySize: 100,
      prompts: [40, 80],
      jump: 'previous',
    });
    actor.stop();
  });

  /** Copy the last output with a system clipboard whose write does `writeText`. */
  async function copyLastOutput(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const { runtime } = fakeTransport({
        send: async ({ cmd }) => (cmd === 'get_last_command_output' ? { text: 'ok\nfine' } : null),
      });
      const { actor, events } = spawnTmuxActor(runtime);
      actor.getSnapshot().children.tmux!.send({ type: 'COPY_LAST_OUTPUT', paneId: '%1' });
      await waitFor(() => events.some((e) => e.type === 'NOTIFY'));
      actor.stop();
      return events.find((e) => e.type === 'NOTIFY');
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  }

  it('COPY_LAST_OUTPUT puts the text on the clipboard and says how much', async () => {
    const written: string[] = [];
    const notice = await copyLastOutput(async (text) => {
      written.push(text);
    });

    expect(written).toEqual(['ok\nfine']);
    expect(notice).toMatchObject({ kind: 'info', text: 'Copied the last output: 7 characters' });
  });

  // A browser may refuse a write that comes a round trip after the click.
  it('says the copy failed when the clipboard refused it, not that it copied', async () => {
    const notice = await copyLastOutput(() => Promise.reject(new Error('NotAllowedError')));

    expect(notice).toMatchObject({
      kind: 'error',
      text: 'Pane %1 could not copy 7 chars: the browser wants a key or a click first',
    });
  });

  it('a shell that marks no output copies nothing and says why', async () => {
    delete (globalThis as { __tmuxyLastClipboard?: unknown }).__tmuxyLastClipboard;
    const { runtime } = fakeTransport({
      send: async ({ cmd }) => (cmd === 'get_last_command_output' ? { text: null } : null),
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor.getSnapshot().children.tmux!.send({ type: 'COPY_LAST_OUTPUT', paneId: '%1' });

    await waitFor(() => events.some((e) => e.type === 'NOTIFY'));
    expect(events.find((e) => e.type === 'NOTIFY')?.text).toBe(
      'No command output to copy: this shell marks none',
    );
    expect((globalThis as { __tmuxyLastClipboard?: unknown }).__tmuxyLastClipboard).toBeUndefined();
    actor.stop();
  });
});

describe('tmuxActor — the activity inbox', () => {
  it('FETCH_ACTIVITY lists every session’s panes and answers with the rows, most urgent first', async () => {
    const asked: string[] = [];
    const listing = [
      'work\t@1\t0\t%1\tworking\t\tcargo\t\t\tmain',
      'play\t@5\t0\t%7\tneeds-input\t\tclaude\t\t\tmain',
    ].join('\n');
    const { runtime } = fakeTransport({
      answersQueries: true,
      send: async (call) => {
        if (call.cmd !== 'query_tmux') return null;
        asked.push(call.args.command);
        return listing;
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor.getSnapshot().children.tmux!.send({ type: 'FETCH_ACTIVITY', go: 'most-urgent' });

    await waitFor(() => events.some((e) => e.type === 'ACTIVITY_LOADED'));
    const loaded = events.find((e) => e.type === 'ACTIVITY_LOADED')!;
    expect((loaded.rows as { paneId: string }[]).map((r) => r.paneId)).toEqual(['%7', '%1']);
    expect(loaded.go).toBe('most-urgent');
    expect(asked[0].startsWith('list-panes -a ')).toBe(true);
    actor.stop();
  });

  it('GO_TO_PANE puts the pane in front in its session, then moves the client there', async () => {
    const ran: string[] = [];
    const { runtime } = fakeTransport({
      send: async (call) => {
        if (call.cmd === 'run_tmux_command') ran.push(call.args.command);
        return null;
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor
      .getSnapshot()
      .children.tmux!.send({ type: 'GO_TO_PANE', paneId: '%7', windowId: '@5', session: 'play' });

    await waitFor(() => events.some((e) => e.type === 'SWITCH_SESSION'));
    expect(ran).toEqual(['select-window -t @5', 'select-pane -t %7']);
    expect(events.find((e) => e.type === 'SWITCH_SESSION')).toEqual({
      type: 'SWITCH_SESSION',
      sessionName: 'play',
    });
    actor.stop();
  });
});

describe('tmuxActor — the client size report', () => {
  const report = { type: 'SET_CLIENT_SIZE', cols: 120, rows: 30 } as const;
  const unreported = (events: Array<{ type: string }>) =>
    events.filter((e) => e.type === 'CLIENT_SIZE_UNREPORTED');
  /** The app reports its size once connected (a server is sent nothing before). */
  const connected = (events: Array<{ type: string }>) =>
    waitFor(() => events.some((e) => e.type === 'TMUX_CONNECTED'));

  // The app reports a size once, so the actor has to say when the one report
  // was lost: nothing else would send it again.
  it('tells the parent when a report did not reach the backend', async () => {
    const { runtime } = fakeTransport({
      send: async () => {
        throw { error: 'connection reset', kind: 'network' };
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    await connected(events);
    actor.getSnapshot().children.tmux!.send(report);
    await waitFor(() => unreported(events).length > 0);
    expect(unreported(events)).toEqual([{ type: 'CLIENT_SIZE_UNREPORTED', cols: 120, rows: 30 }]);
    actor.stop();
  });

  it('says nothing of a report the backend took', async () => {
    const transport = fakeTransport();
    const { actor, events } = spawnTmuxActor(transport.runtime);
    await connected(events);
    actor.getSnapshot().children.tmux!.send(report);
    await waitFor(() => transport.invocations.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unreported(events)).toEqual([]);
    actor.stop();
  });
});

describe('tmuxActor — the client size in the connection log', () => {
  // A failed connect shows the log in its Details: a size a server was never
  // sent must not read there as one it was.
  it('logs a size only once the backend is sent it', async () => {
    let open = () => {};
    const transport = fakeTransport({
      connect: () => new Promise<void>((resolve) => (open = resolve)),
    });
    const { actor, events } = spawnTmuxActor(transport.runtime);
    const tmux = actor.getSnapshot().children.tmux!;
    const report = { type: 'SET_CLIENT_SIZE', cols: 120, rows: 30 } as const;
    const logged = () =>
      events.filter(
        (e) => e.type === 'LOG_APPEND' && String(e.message).startsWith('set_client_size'),
      );

    tmux.send(report);
    // A call after it, which the backend is sent: the size was handled by then.
    tmux.send({ type: 'INVOKE', cmd: 'detach_client', args: {} });
    await waitFor(() => transport.invocations.length > 0);
    expect(transport.invocations.map((call) => call.cmd)).toEqual(['detach_client']);
    expect(logged()).toEqual([]);

    open();
    await waitFor(() => events.some((e) => e.type === 'TMUX_CONNECTED'));
    tmux.send(report);
    await waitFor(() => transport.invocations.length > 1);
    expect(transport.invocations.map((call) => call.cmd)).toEqual([
      'detach_client',
      'set_client_size',
    ]);
    expect(logged().map((e) => e.message)).toEqual(['set_client_size cols=120 rows=30']);
    actor.stop();
  });
});

describe('tmuxActor — switching session', () => {
  it('says when a switch opened a new stream, so its state can be asked for', async () => {
    const switched: string[] = [];
    const { runtime } = fakeTransport({
      switchSession: async (name) => {
        switched.push(name);
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor.getSnapshot().children.tmux!.send({ type: 'SWITCH_SESSION', sessionName: 'play' });

    await waitFor(() => events.some((e) => e.type === 'TMUX_SESSION_SWITCHED'));
    expect(switched).toEqual(['play']);
    actor.stop();
  });

  // The desktop moves its one client with switch-client and does not wait for
  // it: a fetch then could answer with the session it was leaving.
  it('says nothing when the one client moved instead, as on the desktop', async () => {
    const ran: string[] = [];
    const { runtime } = fakeTransport({
      send: async (call) => {
        if (call.cmd === 'run_tmux_command') ran.push(call.args.command);
        return null;
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    actor.getSnapshot().children.tmux!.send({ type: 'SWITCH_SESSION', sessionName: 'play' });

    await waitFor(() => ran.length > 0);
    await new Promise((r) => setTimeout(r, 20));
    expect(ran[0]).toContain('switch-client');
    expect(events.some((e) => e.type === 'TMUX_SESSION_SWITCHED')).toBe(false);
    actor.stop();
  });
});

describe('tmuxActor — plugin guards before a close', () => {
  const ask = (actor: AnyActorRef, ticket: number) =>
    actor.getSnapshot().children.tmux!.send({
      type: 'RUN_CLOSE_GUARDS',
      event: 'pane.close',
      target: '%3',
      ticket,
    });

  it('answers the ticket with what the guards said', async () => {
    const objection = { plugin: 'git', guard: 'unpushed', message: '2 commits not pushed' };
    const calls: BackendCall[] = [];
    const { runtime } = fakeTransport({
      send: async (call) => {
        calls.push(call);
        return { objections: [objection] };
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    ask(actor, 4);
    await waitFor(() => events.some((e) => e.type === 'CLOSE_GUARDS_ANSWERED'));
    expect(calls).toEqual([
      { cmd: 'run_close_guards', args: { event: 'pane.close', target: '%3' } },
    ]);
    expect(events.find((e) => e.type === 'CLOSE_GUARDS_ANSWERED')).toMatchObject({
      ticket: 4,
      objections: [objection],
    });
    actor.stop();
  });

  it('a call that fails is one objection: plugins could not check', async () => {
    const { runtime } = fakeTransport({
      send: async () => {
        throw { error: 'plugins answer only where tmuxy runs', kind: 'unavailable' };
      },
    });
    const { actor, events } = spawnTmuxActor(runtime);
    ask(actor, 5);
    await waitFor(() => events.some((e) => e.type === 'CLOSE_GUARDS_ANSWERED'));
    const answer = events.find((e) => e.type === 'CLOSE_GUARDS_ANSWERED');
    expect(answer).toMatchObject({ ticket: 5, objections: [{ plugin: 'plugins', guard: '' }] });
    expect(
      (answer?.objections as Array<{ message: string }>)[0].message.startsWith(
        'plugins: could not check (',
      ),
    ).toBe(true);
    actor.stop();
  });
});
