/**
 * A swap is drawn before tmux answers it: the two panes trade boxes. tmux's
 * answer is not always that trade (the swap unzooms a zoomed tab, another
 * client resizes it), and then what tmux has is what must be drawn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { makeTmuxStore, type TmuxStore } from '../TmuxStore';
import { TmuxOp } from '../../../domain/commands';
import { pid, wirePane, wireSession, wireWindow } from '../../../test/wire';
import { fakeTransport } from '../../../test/transport';

type Box = readonly [x: number, y: number, width: number, height: number];
type Boxes = Record<string, Box>;

const LEFT: Box = [0, 1, 69, 29];
const RIGHT: Box = [70, 1, 69, 29];
const WHOLE: Box = [0, 1, 139, 29];

/** tmux's state: one tab, a pane on each box. */
const state = (boxes: Boxes, zoomed = false) =>
  wireSession({
    panes: Object.entries(boxes).map(([id, [x, y, width, height]], index) =>
      wirePane({ id: index, tmux_id: pid(id), x, y, width, height, active: index === 0 }),
    ),
    windows: [wireWindow({ zoomed })],
    total_width: 139,
    total_height: 30,
  });

/** The box each pane is drawn on. */
const drawn = (store: TmuxStore): Boxes =>
  Object.fromEntries(
    store.getModel().derived.panes.map((p) => [p.tmuxId, [p.x, p.y, p.width, p.height]]),
  );

const swap = (source: string, target: string) =>
  TmuxOp.Swap({ sourcePaneId: pid(source), targetPaneId: pid(target), keepFocus: true });

/** A store on `boxes`, and a transport whose answer to a command waits for `take`. */
function open(boxes: Boxes, zoomed = false) {
  const waiting: Array<() => void> = [];
  const fake = fakeTransport({
    send: () => new Promise((taken) => waiting.push(() => taken(null))),
  });
  const store = makeTmuxStore();
  store.reconcile(state(boxes, zoomed));
  const sent: Promise<unknown>[] = [];
  return {
    store,
    /** Start a swap: it is drawn, and its command is on its way. */
    send: (source: string, target: string) => {
      sent.push(fake.runtime.runPromise(store.dispatch(swap(source, target))));
    },
    /** The server takes every command sent so far. */
    take: async () => {
      let settled = false;
      void Promise.all(sent.splice(0)).then(() => {
        settled = true;
      });
      // The transport sends one command at a time: a turn of the runtime's
      // scheduler brings the next one out, and its answer in.
      while (!settled) {
        await vi.advanceTimersByTimeAsync(0);
        for (const taken of waiting.splice(0)) taken();
      }
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('a swap tmux answers with another layout than the trade', () => {
  it('is drawn as tmux has it at once, when the swap unzoomed the tab', async () => {
    // `%0` zoomed: `%1`, hidden, keeps the right half it had.
    const { store, send, take } = open({ '%0': WHOLE, '%1': RIGHT }, true);
    const rolledBack: string[] = [];
    store.subscribeRollbacks((entries) => rolledBack.push(...entries.map((e) => e.reason)));
    send('%0', '%1');
    await take();
    expect(drawn(store)).toEqual({ '%0': RIGHT, '%1': WHOLE });

    store.reconcile(state({ '%0': RIGHT, '%1': LEFT }));

    expect(drawn(store)).toEqual({ '%0': RIGHT, '%1': LEFT });
    expect(store.getModel().ops).toEqual([]);
    expect(rolledBack).toEqual([]);
  });

  const cells = fc.integer({ min: 2, max: 60 });
  const box = fc.tuple(
    fc.integer({ min: 0, max: 80 }),
    fc.integer({ min: 0, max: 30 }),
    cells,
    cells,
  );
  /** Further from `from` than the one cell a rounding moves a box. */
  const left = (now: Box, from: Box) => now.some((cell, i) => Math.abs(cell - from[i]) > 1);

  it('is drawn as tmux has it once the command is taken, whichever comes first', async () => {
    await fc.assert(
      fc.asyncProperty(
        cells,
        cells,
        cells,
        box,
        box,
        fc.boolean(),
        fc.nat({ max: 2 }),
        async (width, otherWidth, height, sourceNow, targetNow, takenFirst, stale) => {
          const before: Boxes = {
            '%0': [0, 1, width, height],
            '%1': [width + 1, 1, otherWidth, height],
          };
          fc.pre(left(sourceNow, before['%0']) && left(targetNow, before['%1']));
          const answer: Boxes = { '%0': sourceNow, '%1': targetNow };
          const { store, send, take } = open(before);
          send('%0', '%1');
          if (takenFirst) await take();
          // States from before the swap leave it drawn.
          for (let i = 0; i < stale; i += 1) {
            store.reconcile(state(before));
            expect(drawn(store)).toEqual({ '%0': before['%1'], '%1': before['%0'] });
          }
          store.reconcile(state(answer));
          if (!takenFirst) {
            await take();
            await vi.advanceTimersByTimeAsync(500);
          }
          expect(drawn(store)).toEqual(answer);
          expect(store.getModel().ops).toEqual([]);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('a swap tmux has not answered yet', () => {
  it('stays drawn over a state from before it, and the trade confirms it', async () => {
    const { store, send, take } = open({ '%0': LEFT, '%1': RIGHT });
    send('%0', '%1');
    await take();
    const seen: Boxes[] = [];
    store.subscribe(() => seen.push(drawn(store)));

    store.reconcile(state({ '%0': LEFT, '%1': RIGHT }));
    expect(store.getModel().ops).toHaveLength(1);
    store.reconcile(state({ '%0': RIGHT, '%1': LEFT }));

    expect(store.getModel().ops).toEqual([]);
    expect(seen.length).toBeGreaterThan(1);
    for (const boxes of seen) expect(boxes).toEqual({ '%0': RIGHT, '%1': LEFT });
  });

  it('stays drawn over another client’s resize while its command is on its way', async () => {
    const { store, send, take } = open({ '%0': LEFT, '%1': RIGHT });
    send('%0', '%1');

    store.reconcile(state({ '%0': [0, 1, 59, 29], '%1': [60, 1, 59, 29] }));
    expect(drawn(store)).toEqual({ '%0': RIGHT, '%1': LEFT });
    expect(store.getModel().ops).toHaveLength(1);

    await take();
    store.reconcile(state({ '%0': [60, 1, 59, 29], '%1': [0, 1, 59, 29] }));
    expect(drawn(store)).toEqual({ '%0': [60, 1, 59, 29], '%1': [0, 1, 59, 29] });
    expect(store.getModel().ops).toEqual([]);
  });

  it('stays drawn through a drag across three panes on a slow link, each swap over the ones before it', async () => {
    const A: Box = [0, 1, 45, 29];
    const B: Box = [46, 1, 45, 29];
    const C: Box = [92, 1, 47, 29];
    const { store, send, take } = open({ '%0': A, '%1': B, '%2': C });
    for (const target of ['%1', '%2', '%1']) send('%0', target);
    await take();
    const end = { '%0': A, '%1': C, '%2': B };
    const seen: Boxes[] = [];
    store.subscribe(() => seen.push(drawn(store)));

    // Nothing from tmux yet: the store looks again at the state it has.
    await vi.advanceTimersByTimeAsync(600);
    expect(store.getModel().ops).toHaveLength(3);
    // Then tmux's answer to each swap, one at a time.
    store.reconcile(state({ '%0': B, '%1': A, '%2': C }));
    store.reconcile(state({ '%0': C, '%1': A, '%2': B }));
    store.reconcile(state(end));

    expect(store.getModel().ops).toEqual([]);
    for (const boxes of seen) expect(boxes).toEqual(end);
  });
});
