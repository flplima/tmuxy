/**
 * The web transport through its whole connection lifecycle: Q5, C3 and S6 in
 * `docs/INVARIANTS*.md`, checked over orderings fast-check picks.
 *
 * The scripted tests each pin one ordering of a stream drop, a reconnect, a
 * session switch and an initial-state answer; the bugs on this seam were all
 * the orderings nobody wrote down. Here the server is a model — each session
 * counts its emissions, and emission `i` sets the active pane to `%i`, so a
 * state says how old it is — and the user types numbered keys through the
 * real adapter, sequencer and command lane. Whatever happens in between:
 *
 * - every key settles, is posted at most once, and is posted unless a session
 *   switch came after it: a key is taken once it is batched, and a switch
 *   ends its wait for the stream (Q5), so only a switch may cost a key;
 * - keys reach the server in the order they were typed, numbered 1, 2, … per
 *   connection;
 * - no state the transport hands the app (published, or answered to
 *   `fetchState`) is older than one it already handed over for that session,
 *   or belongs to a session the client has left;
 * - once the stream is back and every answer is in, the client shows the
 *   server's latest state.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { Effect, Layer, ManagedRuntime, Schedule, Stream } from 'effect';
import { TmuxOp } from '../../../../domain/commands';
import { makeSequencedTransport } from '../../stateFeed';
import { TmuxTransport, type TmuxTransportService } from '../../TmuxTransport';
import { HttpAdapter } from '../HttpAdapter';
import { REOPEN_AFTER_DROP_MS } from '../httpStream';
import { installMockEventSource, MockEventSource } from './mockEventSource';

type Step = 'key' | 'emit' | 'drop' | 'reconnect' | 'switch' | 'resize' | 'fetch' | 'answer';
const arbStep: fc.Arbitrary<Step> = fc.constantFrom<Step>(
  'key',
  'key',
  'key',
  'emit',
  'emit',
  'drop',
  'reconnect',
  'switch',
  'resize',
  'fetch',
  'answer',
);

const sessionOf = (url: string) => new URL(url).searchParams.get('session') ?? 'tmuxy';

/** Session `name`'s state after its emission `i`: the active pane is the clock. */
const serverState = (name: string, i: number) => ({
  session_name: name,
  active_window_id: '@1',
  active_pane_id: `%${i}`,
  panes: [],
  windows: [{ id: '@1', index: 1, name: 'w', active: true, window_type: 'tab' }],
  total_width: 80,
  total_height: 24,
  seq: i,
});
const clockOf = (state: { active_pane_id: string | null }) =>
  Number(String(state.active_pane_id).slice(1));

interface Post {
  connection: string;
  seq: string | undefined;
  keys: number[];
}

interface Handed {
  how: 'published' | 'answered';
  session: string;
  clock: number;
  seq: number | undefined;
}

/** One run: the adapter under a model server and a model user. */
async function play(steps: Step[]): Promise<string[]> {
  const problems: string[] = [];
  const counts = new Map<string, number>([['tmuxy', 1]]);
  const emitted = (name: string) => counts.get(name) ?? 1;
  const greeted = new Set<MockEventSource>();
  let connectionIds = 0;
  let session = 'tmuxy';
  const pendingAnswers: Array<() => void> = [];
  const posts: Post[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: { headers: Record<string, string>; body: string }) => {
      const { cmd, args } = JSON.parse(init.body) as { cmd: string; args: { command?: string } };
      const ok = (result: unknown) => ({ ok: true, json: async () => ({ result }) });
      if (cmd === 'get_initial_state') {
        // The snapshot is taken when the request reaches the server; the
        // answer lands whenever the script says.
        const name = sessionOf(url);
        const snapshot = serverState(name, emitted(name));
        return new Promise((resolve) => pendingAnswers.push(() => resolve(ok(snapshot))));
      }
      posts.push({
        connection: init.headers['X-Connection-Id'],
        seq: init.headers['X-Command-Seq'],
        keys: [...(args.command ?? '').matchAll(/k(\d+)\./g)].map((m) => Number(m[1])),
      });
      return Promise.resolve(ok(null));
    }),
  );

  const adapter = new HttpAdapter({ reconnectSchedule: Schedule.spaced('1 millis') });
  const runtime = ManagedRuntime.make(
    Layer.scoped(TmuxTransport, makeSequencedTransport(adapter, { latestPerFrame: false })),
  );
  const call = <A, E>(f: (t: TmuxTransportService) => Effect.Effect<A, E>) =>
    runtime.runPromise(Effect.flatMap(TmuxTransport, f));

  /** The newest state handed over per session, to compare each next one against. */
  const newest = new Map<string, number>();
  const hand = (h: Handed) => {
    if (h.session !== session) {
      problems.push(`${h.how} a state of ${h.session} while on ${session}`);
      return;
    }
    if (h.seq !== undefined && h.seq !== h.clock) {
      problems.push(`${h.how} a state numbered ${h.seq} that is the server's at ${h.clock}`);
    }
    const before = newest.get(h.session) ?? 0;
    if (h.clock < before) {
      problems.push(`${h.how} ${h.session} at ${h.clock} after ${before}`);
    }
    newest.set(h.session, Math.max(before, h.clock));
  };
  void runtime.runPromise(
    Effect.scoped(
      Effect.flatMap(
        Effect.flatMap(TmuxTransport, (t) => t.subscribe),
        Stream.runForEach((e) =>
          Effect.sync(() => {
            if (e._tag !== 'State') return;
            hand({
              how: 'published',
              session: e.state.session_name,
              clock: clockOf(e.state),
              seq: e.state.seq ?? undefined,
            });
          }),
        ),
      ),
    ),
  );

  const latest = () => MockEventSource.instances[MockEventSource.instances.length - 1];
  const live = () => {
    const es = latest();
    return es && greeted.has(es) && !es.closed ? es : null;
  };
  const tick = () => vi.advanceTimersByTimeAsync(20);
  const greet = async () => {
    if (live()) return;
    // A dropped stream reopens after its pause; a switch opens one at once.
    if (!latest() || latest().closed) await vi.advanceTimersByTimeAsync(REOPEN_AFTER_DROP_MS + 5);
    const es = latest();
    if (!es || es.closed || greeted.has(es)) return;
    greeted.add(es);
    const name = sessionOf(es.url);
    es.emit('connection-info', { data: { connection_id: (connectionIds += 1) } });
    es.emit('state-update', {
      data: { type: 'full', state: serverState(name, emitted(name)) },
    });
    await tick();
  };

  const keys: Array<{ n: number; settled: 'pending' | 'taken' | 'refused'; why?: string }> = [];
  const switchedAfter: number[] = [];
  const answers: Array<Promise<void>> = [];

  const connected = call((t) => t.connect);
  await vi.advanceTimersByTimeAsync(0);
  await greet();
  await connected;
  await call((t) => t.setClientSize({ cols: 80, rows: 24 }));

  const ask = () => {
    const asked = switchedAfter.length;
    answers.push(
      call((t) => t.fetchState({ cols: 80, rows: 24 })).then(
        (state) =>
          hand({
            how: 'answered',
            session: state.session_name,
            clock: clockOf(state),
            seq: state.seq ?? undefined,
          }),
        // A request the switch cut off is no state handed over.
        () => {
          if (asked === switchedAfter.length) problems.push(`an initial-state request failed`);
        },
      ),
    );
  };

  for (const step of steps) {
    switch (step) {
      case 'key': {
        const key = { n: keys.length + 1, settled: 'pending' as const } as (typeof keys)[number];
        keys.push(key);
        void call((t) => t.run(TmuxOp.SendText({ target: '%1', text: `k${key.n}.` }))).then(
          () => (key.settled = 'taken'),
          (e: unknown) => {
            key.settled = 'refused';
            key.why = String((e as { message?: string })?.message ?? e);
          },
        );
        break;
      }
      case 'emit': {
        const name = session;
        counts.set(name, emitted(name) + 1);
        const es = live();
        if (es && sessionOf(es.url) === name) {
          es.emit('state-update', {
            data: {
              type: 'delta',
              delta: { seq: emitted(name), active_pane_id: `%${emitted(name)}` },
            },
          });
        }
        break;
      }
      case 'drop':
        live()?.onerror?.(new Event('error'));
        break;
      case 'reconnect':
        await greet();
        break;
      case 'switch': {
        session = session === 'tmuxy' ? 'other' : 'tmuxy';
        switchedAfter.push(keys.length);
        void call((t) => t.switchSession(session)).catch(() => undefined);
        break;
      }
      case 'resize':
        void call((t) => t.setClientSize({ cols: 80, rows: 24 })).catch(() => undefined);
        break;
      case 'fetch':
        ask();
        break;
      case 'answer':
        pendingAnswers.shift()?.();
        break;
    }
    await tick();
  }

  // The stream comes back and every answer lands, refetches included.
  for (let round = 0; round < 20 && (!live() || pendingAnswers.length > 0); round += 1) {
    await greet();
    while (pendingAnswers.length > 0) {
      pendingAnswers.shift()?.();
      await tick();
    }
  }
  await tick();
  await Promise.all(answers);

  const lastSwitch = (n: number) => switchedAfter.some((after) => after >= n);
  for (const key of keys) {
    const sent = posts.filter((p) => p.keys.includes(key.n)).length;
    if (key.settled === 'pending') problems.push(`key ${key.n} never settled`);
    if (sent > 1) problems.push(`key ${key.n} posted ${sent} times`);
    if (sent === 0 && !lastSwitch(key.n)) {
      problems.push(`key ${key.n} ${key.settled} but never posted, with no switch after it`);
    }
    if (key.settled === 'refused' && !lastSwitch(key.n)) {
      problems.push(`key ${key.n} refused with no switch after it: ${key.why}`);
    }
  }
  const order = posts.flatMap((p) => p.keys);
  if (order.some((n, i) => i > 0 && n < order[i - 1])) {
    problems.push(`keys posted out of order: ${order.join(',')}`);
  }
  const byConnection = new Map<string, string[]>();
  for (const p of posts) {
    if (p.seq !== undefined) {
      byConnection.set(p.connection, [...(byConnection.get(p.connection) ?? []), p.seq]);
    }
  }
  for (const [connection, seqs] of byConnection) {
    const expected = seqs.map((_, i) => String(i + 1));
    if (seqs.join() !== expected.join()) {
      problems.push(`connection ${connection} numbered ${seqs.join(',')}`);
    }
  }
  if ((newest.get(session) ?? 0) !== emitted(session)) {
    problems.push(`ended on ${session} at ${newest.get(session)}, server at ${emitted(session)}`);
  }

  adapter.disconnect();
  await runtime.dispose();
  return problems;
}

describe('HttpAdapter through drops, reconnects, switches and late answers', () => {
  let restoreEventSource: () => void;

  beforeEach(() => {
    restoreEventSource = installMockEventSource();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    restoreEventSource();
    vi.unstubAllGlobals();
  });

  it('no key lost or doubled, and no state older than one already shown, whatever the order', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbStep, { minLength: 1, maxLength: 30 }), async (steps) => {
        MockEventSource.instances = [];
        MockEventSource.onOpen = [];
        expect((await play(steps)).join('\n')).toBe('');
      }),
      { numRuns: 100 },
    );
  }, 120_000);
});
