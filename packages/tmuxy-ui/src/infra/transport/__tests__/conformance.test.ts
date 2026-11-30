/**
 * Every transport driver keeps the same promises to the `TmuxTransport`
 * service, whichever host is behind it. A second host re-implementing the
 * server's contract is where a divergence hides (a guest that answered what
 * the server refuses, a desktop that dropped what the web kept), so each
 * driver here runs the same table of claims against a fake of its own I/O
 * over one scripted tmux:
 *
 * - a fire-and-forget op (`run_tmux_command`) resolves null;
 * - a read (`query_tmux`) is answered in-band, on the call that asked;
 * - tmux's refusal comes back framed as `{ error, kind }`: a TmuxError
 *   carrying tmux's message, on an op and on a read alike;
 * - ops reach tmux in the order they were run, keystrokes among them;
 * - a driver that `ordersSends` hands the next op over before the last is
 *   answered (none holds it behind an answer the lane chose not to wait for);
 * - an op run while the link is down reaches tmux once it is back;
 * - after `disconnect()`, a call settles rather than hangs.
 *
 * Drivers run here: the web's `HttpAdapter` (a scripted EventSource and
 * `fetch`), the desktop's `TauriAdapter` (`invoke` and `listen` mocked), the
 * in-browser `GuestTmuxAdapter` (over an engine whose routing and tmux are
 * scripted) and the stories' `FixtureAdapter`. Not run here:
 * `V86TmuxAdapter` is the guest adapter over a `V86Engine`, which needs the
 * v86 emulator and the tmuxy-wasm core of a real browser; its adapter is the
 * guest row, and its engine is held by `npm run test-storybook:v86`. The
 * `fakeTransport` of `test/transport.ts` is a test double, not a driver.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Effect, PubSub, Schedule } from 'effect';
import { backendCall } from '../../../domain/backendCalls';
import { TmuxOp } from '../../../domain/commands';
import type { CommandFailure } from '../../../domain/wire';
import { Unsupported, type TransportDriver } from '../driver';
import type { DriverEvent, TransportEvent } from '../events';
import { serviceOver } from '../TmuxTransport';
import { HttpAdapter } from '../drivers/HttpAdapter';
import { GuestTmuxAdapter } from '../drivers/guest/GuestTmuxAdapter';
import { GuestEngine } from '../drivers/guest/GuestEngine';
import { EMPTY_STATE, type Reply, type Routed } from '../drivers/guest/controlMode';
import { FixtureAdapter } from '../../../stories/fixtures/FixtureAdapter';
import {
  installMockEventSource,
  MockEventSource,
  stream,
} from '../drivers/__tests__/mockEventSource';

/** The desktop host, as far as the webview reaches it: `dispatch`, and the window's events. */
const tauriHost = vi.hoisted(() => ({
  dispatch: (_request: unknown): Promise<unknown> => Promise.resolve(null),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (cmd: string, args: { request: unknown }) =>
    cmd === 'dispatch' ? tauriHost.dispatch(args.request) : Promise.resolve(null),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, handler: (event: { payload: unknown }) => void) => {
    tauriHost.listeners.set(event, handler);
    return Promise.resolve(() => tauriHost.listeners.delete(event));
  },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ label: 'main' }),
}));
const { TauriAdapter } = await import('../drivers/TauriAdapter');

/** A command carrying this is refused by the scripted tmux. */
const REFUSED = 'refused-by-tmux';

/**
 * One tmux behind every host: it keeps what reaches it in arrival order,
 * answers a read with a line of its own, and refuses what says `REFUSED`.
 * `hold()` keeps every answer back until `release()`, so a test can see
 * what arrives before the first is answered.
 */
function scriptedTmux() {
  const received: string[] = [];
  let gate: Promise<void> | null = null;
  let open = () => {};
  const take = async (command: string): Promise<void> => {
    received.push(command);
    if (gate) await gate;
    if (command.includes(REFUSED)) {
      throw { error: `tmux refused: ${command}`, kind: 'tmux' } satisfies CommandFailure;
    }
  };
  const query = async (command: string): Promise<string> => {
    await take(command);
    return `answer to ${command}`;
  };
  return {
    received,
    take,
    query,
    hold: () => {
      gate = new Promise((resolve) => (open = resolve));
    },
    release: () => {
      gate = null;
      open();
    },
    /** A backend call as the native hosts' `handle` answers it. */
    dispatch: async (call: unknown): Promise<unknown> => {
      const { cmd, args } = call as { cmd: string; args: { command: string } };
      if (cmd === 'run_tmux_command') return take(args.command).then(() => null);
      if (cmd === 'query_tmux') return query(args.command);
      return cmd === 'greeting' ? [] : null;
    },
  };
}
type ScriptedTmux = ReturnType<typeof scriptedTmux>;

interface Harness {
  /** What the service lifts: every member but the events, whose union differs per driver. */
  readonly driver: Omit<TransportDriver<DriverEvent>, 'events'>;
  readonly tmux: ScriptedTmux;
  /** The host's side of a connect the driver started: its greeting, where it has to send one. */
  greet(): Promise<void>;
  /** Drop the link and bring it back; null where there is no link (the page is the host). */
  readonly link: { drop(): void; restore(): Promise<void> } | null;
}

function httpHarness(): Harness {
  const tmux = scriptedTmux();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      try {
        const result = await tmux.dispatch(JSON.parse(String(init?.body)));
        return { ok: true, status: 200, json: () => Promise.resolve({ result }) };
      } catch (failure) {
        return { ok: false, status: 500, json: () => Promise.resolve(failure) };
      }
    }),
  );
  const driver = new HttpAdapter({ reconnectSchedule: Schedule.spaced('1 millis') });
  let opened = 0;
  const open = async () => {
    const es = await stream(opened++);
    es.emit('connection-info', { data: { connection_id: opened } });
  };
  return {
    driver,
    tmux,
    greet: open,
    link: {
      drop: () => MockEventSource.instances[opened - 1].onerror?.(new Event('error')),
      restore: open,
    },
  };
}

function tauriHarness(): Harness {
  const tmux = scriptedTmux();
  tauriHost.dispatch = tmux.dispatch;
  const hostSays = (event: string, payload: unknown) =>
    tauriHost.listeners.get(event)?.({ payload });
  const driver = new TauriAdapter();
  return {
    driver,
    tmux,
    greet: async () => {},
    link: {
      drop: () => hostSays('reconnecting', null),
      restore: async () => hostSays('state-update', { type: 'full', state: EMPTY_STATE }),
    },
  };
}

/**
 * A guest machine whose routing and tmux are scripted: the wasm core's
 * policy is tmuxy-core's own (held by its Rust tests), so what is under
 * test is how the adapter frames what the engine answers.
 */
class ScriptedEngine extends GuestEngine {
  private running = true;
  constructor(private readonly tmux: ScriptedTmux) {
    super();
  }
  send(): void {}
  protected async doBoot(): Promise<void> {}
  protected async doReset(): Promise<void> {}
  protected teardown(): void {
    this.running = false;
  }
  protected haltMachine(): void {}
  protected continueMachine(): void {}
  route(command: string): Routed {
    return { routed: command };
  }
  reportsFailure(command: string): boolean {
    return !command.startsWith('send-keys');
  }
  run(command: string): void {
    if (this.running) this.tmux.take(command).catch(() => {});
  }
  async ask(command: string): Promise<Reply> {
    if (!this.running) return { output: '', error: 'the guest is not running' };
    try {
      return { output: await this.tmux.query(command), error: null };
    } catch (failure) {
      return { output: '', error: (failure as CommandFailure).error };
    }
  }
}

function guestHarness(): Harness {
  const tmux = scriptedTmux();
  const driver = new GuestTmuxAdapter(new ScriptedEngine(tmux), true, {
    url: '/state.bin',
    session: 'conformance',
  });
  return { driver, tmux, greet: async () => {}, link: null };
}

function fixtureHarness(): Harness {
  const tmux = scriptedTmux();
  const driver = new FixtureAdapter({
    fixture: {
      cols: 80,
      rows: 24,
      keybindings: {
        prefix_key: 'C-b',
        repeat_time_ms: 500,
        prefix_bindings: [],
        root_bindings: [],
        tables: {},
      },
      states: { start: EMPTY_STATE },
    },
    start: 'start',
    failCommand: (command) => {
      tmux.received.push(command);
      return command.includes(REFUSED) && `tmux refused: ${command}`;
    },
  });
  return { driver, tmux, greet: async () => {}, link: null };
}

interface Row {
  readonly name: string;
  readonly make: () => Harness;
  /** Whether `tmux.hold()` reaches the driver's answers: a recording answers on its own. */
  readonly holds: boolean;
}

const DRIVERS: ReadonlyArray<Row> = [
  { name: 'HttpAdapter', make: httpHarness, holds: true },
  { name: 'TauriAdapter', make: tauriHarness, holds: true },
  { name: 'GuestTmuxAdapter', make: guestHarness, holds: true },
  { name: 'FixtureAdapter', make: fixtureHarness, holds: false },
];

let restoreEventSource: () => void;
beforeEach(() => {
  restoreEventSource = installMockEventSource();
});
afterEach(() => {
  restoreEventSource();
  vi.unstubAllGlobals();
});

/** The service over the harness's driver, connected. */
async function connected(harness: Harness) {
  const pubsub = Effect.runSync(PubSub.unbounded<TransportEvent>());
  const { service } = serviceOver(harness.driver, pubsub);
  const connecting = Effect.runPromise(service.connect);
  await harness.greet();
  await connecting;
  return service;
}

const raw = (command: string) => TmuxOp.RawCommand({ command });
const keys = (text: string) => TmuxOp.SendKeys({ target: '%1', keys: text });
/** Let every pending promise chain run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Where `marker` first arrived, or -1. */
const arrival = (tmux: ScriptedTmux, marker: string) =>
  tmux.received.findIndex((command) => command.includes(marker));

describe.each(DRIVERS)('$name keeps the transport contract', ({ make }) => {
  it('resolves a fire-and-forget op with null, and the service op with nothing', async () => {
    const harness = make();
    const service = await connected(harness);
    const answer = await harness.driver.send(
      backendCall('run_tmux_command', { command: 'display -p raw' }),
    );
    expect(answer).toBeNull();
    await expect(Effect.runPromise(service.run(raw('selectp -t %1')))).resolves.toBeUndefined();
    expect(harness.tmux.received).toEqual(['display -p raw', 'selectp -t %1']);
    harness.driver.disconnect();
  });

  it('answers a read in-band where it says it answers queries, and refuses it typed where not', async () => {
    const harness = make();
    const service = await connected(harness);
    const read = Effect.runPromise(Effect.either(service.query('display -p "#{pane_id}"')));
    if (harness.driver.answersQueries) {
      expect(await read).toMatchObject({
        _tag: 'Right',
        right: 'answer to display -p "#{pane_id}"',
      });
    } else {
      expect(await read).toMatchObject({ _tag: 'Left', left: { _tag: 'TransportError' } });
    }
    harness.driver.disconnect();
  });

  it("frames tmux's refusal of an op and of a read as a TmuxError carrying its message", async () => {
    const harness = make();
    const service = await connected(harness);
    const refused = `selectp -t ${REFUSED}`;
    const opError = await Effect.runPromise(Effect.flip(service.run(raw(refused))));
    expect(opError).toMatchObject({ _tag: 'TmuxError', stderr: `tmux refused: ${refused}` });
    if (harness.driver.answersQueries) {
      const readError = await Effect.runPromise(Effect.flip(service.query(`display ${REFUSED}`)));
      expect(readError).toMatchObject({
        _tag: 'TmuxError',
        stderr: `tmux refused: display ${REFUSED}`,
      });
    }
    harness.driver.disconnect();
  });
});

describe.each(DRIVERS)('$name keeps order and settles', ({ make }) => {
  it('delivers ops to tmux in the order they were run, keystrokes among them', async () => {
    const harness = make();
    const service = await connected(harness);
    const markers = ['first', 'second', 'third', 'fourth', 'fifth'];
    const ops = [
      raw('display first'),
      keys('second'),
      raw('display third'),
      keys('fourth'),
      raw('display fifth'),
    ];
    await Effect.runPromise(Effect.all(ops.map(service.run), { concurrency: 'unbounded' }));
    await settle();
    const order = markers.map((marker) => arrival(harness.tmux, marker));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    harness.driver.disconnect();
  });

  it('settles a call made after disconnect() rather than hanging', async () => {
    const harness = make();
    await connected(harness);
    harness.driver.disconnect();
    const outcome = await Promise.race([
      harness.driver.send(backendCall('run_tmux_command', { command: 'display late' })).then(
        () => 'settled',
        () => 'settled',
      ),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 1_000)),
    ]);
    expect(outcome).toBe('settled');
  });
});

describe.each(DRIVERS.filter((row) => row.holds))(
  '$name says truly whether it orders its sends',
  ({ make }) => {
    it('hands the next op over unanswered when it ordersSends, and the lane waits when not', async () => {
      const harness = make();
      const service = await connected(harness);
      harness.tmux.hold();
      const both = Effect.runPromise(
        Effect.all([service.run(raw('display one')), service.run(raw('display two'))], {
          concurrency: 'unbounded',
        }),
      );
      await settle();
      const expected = harness.driver.ordersSends
        ? ['display one', 'display two']
        : ['display one'];
      expect(harness.tmux.received).toEqual(expected);
      harness.tmux.release();
      await both;
      expect(harness.tmux.received).toEqual(['display one', 'display two']);
      harness.driver.disconnect();
    });
  },
);

describe.each(DRIVERS)('$name keeps an op run while its link is down', ({ make }) => {
  it('delivers it once the link is back, where there is a link to drop', async () => {
    const harness = make();
    const service = await connected(harness);
    const link = harness.link;
    if (link) {
      link.drop();
      const ran = Effect.runPromise(service.run(raw('display while-down')));
      await link.restore();
      await ran;
      expect(arrival(harness.tmux, 'while-down')).toBeGreaterThanOrEqual(0);
    } else {
      // The page is the host: nothing between them to drop.
      expect(harness.driver.reconnectNow()).toBeInstanceOf(Unsupported);
    }
    harness.driver.disconnect();
  });
});
