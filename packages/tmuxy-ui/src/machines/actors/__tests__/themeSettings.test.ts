import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { createActor, createMachine, type AnyActorRef } from 'xstate';
import { createTmuxActor, invokeEvent } from '../tmuxActor';
import { TransportEvent } from '../../../infra/transport/events';
import { fakeTransport } from '../../../test/transport';

/** Long enough for every effect a resolved call starts to have run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

/**
 * The actor over a backend holding one theme. A read is answered with the
 * theme of the moment it was asked at, but only when the test says so, so
 * the answers can land in any order.
 */
function mount() {
  let held = 'default';
  const reads: Array<() => void> = [];
  const writes: Array<(refuse?: boolean) => void> = [];
  /** The theme on the page: the pick at once, then whatever the actor reports. */
  let shown = 'default';
  const settings = () => ({ theme: held, mode: 'dark' }) as never;
  const { runtime, emit } = fakeTransport({
    send: (call) => {
      if (call.cmd === 'get_theme_settings') {
        const answer = settings();
        return new Promise((resolve) => reads.push(() => resolve(answer)));
      }
      if (call.cmd !== 'set_theme') return Promise.resolve(null);
      const { name } = call.args;
      return new Promise((resolve, reject) =>
        writes.push((refuse) => {
          if (refuse) return reject(new Error('refused'));
          held = name;
          // The host pushes the new settings before it answers.
          emit(TransportEvent.ThemeSettings({ settings: settings() }));
          resolve(null);
        }),
      );
    },
  });
  const app = createActor(
    createMachine({
      types: {} as { events: { type: string; theme?: string } },
      invoke: {
        id: 'tmux',
        src: 'tmuxActor',
        input: ({ self }: { self: AnyActorRef }) => ({ parent: self }),
      },
      on: {
        THEME_SETTINGS_RECEIVED: { actions: ({ event }) => void (shown = event.theme ?? shown) },
      },
    }).provide({ actors: { tmuxActor: createTmuxActor(runtime) } } as never),
  ).start();
  const tmux = app.getSnapshot().children.tmux!;
  return {
    reads,
    writes,
    shown: () => shown,
    held: () => held,
    read: () => tmux.send({ type: 'FETCH_THEME_SETTINGS' }),
    pick: (name: string) => {
      shown = name;
      tmux.send(invokeEvent({ cmd: 'set_theme', args: { name } }));
    },
    stop: () => app.stop(),
  };
}

describe('theme settings', () => {
  it('a theme picked while the settings are being read is not taken back by the answer', async () => {
    const app = mount();
    app.read();
    await settle();
    app.pick('nord');
    await settle();
    app.reads.shift()!();
    await settle();
    expect(app.shown()).toBe('nord');

    app.writes.shift()!();
    await settle();
    app.reads.shift()!();
    await settle();
    expect(app.shown()).toBe('nord');
    app.stop();
  });

  // Whatever order the answers land in, a refusal included.
  it('the page keeps the last pick until it is answered, and ends on the theme the session has', async () => {
    const step = fc.oneof(
      fc.record({ kind: fc.constant('pick' as const), name: fc.constantFrom('nord', 'lisa') }),
      fc.record({ kind: fc.constant('read' as const) }),
      fc.record({ kind: fc.constant('answerRead' as const), at: fc.nat(3) }),
      fc.record({ kind: fc.constant('answerWrite' as const), refuse: fc.boolean() }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (steps) => {
        const app = mount();
        await settle();
        let picked = '';
        for (const s of steps) {
          if (s.kind === 'pick') app.pick((picked = s.name));
          else if (s.kind === 'read') app.read();
          else if (s.kind === 'answerRead') {
            app.reads.splice(s.at % (app.reads.length || 1), 1)[0]?.();
          } else app.writes.shift()?.(s.refuse);
          await settle();
          if (app.writes.length > 0) expect(app.shown()).toBe(picked);
        }
        while (app.writes.length > 0 || app.reads.length > 0) {
          app.writes.shift()?.();
          app.reads.pop()?.();
          await settle();
        }
        expect(app.shown()).toBe(app.held());
        app.stop();
      }),
      { numRuns: 60 },
    );
  });
});
