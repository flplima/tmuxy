import { describe, it, expect } from 'vitest';
import { makeTmuxStore } from '../TmuxStore';
import { pid, wid, wirePane, wireSession, wireWindow } from '../../../test/wire';
import { fakeTransport } from '../../../test/transport';
import { TmuxOp } from '../../../domain/commands';

const PANES = ['%1', '%2'] as const;
type Pane = (typeof PANES)[number];
const other = (pane: Pane): Pane => (pane === '%1' ? '%2' : '%1');

/** The session once tmux has moved its focus `moves` times, to `active`. */
const focused = (active: Pane, moves: number) =>
  wireSession({
    panes: PANES.map((id) => wirePane({ tmux_id: pid(id), active: id === active })),
    active_pane_id: pid(active),
    focus_rev: moves,
  });

/** Every subset of `items`, in order: the states a stream may send of those tmux was in. */
const subsets = <T>(items: readonly T[]): T[][] =>
  items.reduce<T[][]>((all, item) => [...all, ...all.map((s) => [...s, item])], [[]]);

describe('a focus this client moved', () => {
  it('is held through every state from before its own moves, and left at once for a move made elsewhere', async () => {
    for (const burst of [1, 2, 3, 4]) {
      const steps = Array.from({ length: burst + 1 }, (_, moves) => ({
        moves,
        active: PANES[moves % 2],
      }));
      for (const seen of subsets(steps)) {
        const fake = fakeTransport();
        const store = makeTmuxStore();
        const shown = () => store.getModel().derived.activePaneId;
        store.reconcile(focused('%1', 0));

        for (const { active } of steps.slice(1)) {
          fake.setNextResult({ kind: 'ok', value: undefined });
          await fake.runtime.runPromise(store.dispatch(TmuxOp.SelectPane({ paneId: pid(active) })));
          expect(shown()).toBe(pid(active));
        }
        const last = steps[burst].active;
        const label = `burst of ${burst}, seeing ${JSON.stringify(seen.map((s) => s.moves))}`;
        for (const { active, moves } of seen) {
          store.reconcile(focused(active, moves));
          expect(shown(), label).toBe(pid(last));
        }

        store.reconcile(focused(other(last), burst + 1));
        expect(shown(), `${label}, then moved back elsewhere`).toBe(pid(other(last)));
      }
    }
  });

  it('is left at once for a third pane a newer move went to, and held where that move may be from before its own', async () => {
    const third = (active: string, moves: number) =>
      wireSession({
        panes: ['%1', '%2', '%3'].map((id) =>
          wirePane({ tmux_id: pid(id), active: id === active }),
        ),
        active_pane_id: pid(active),
        focus_rev: moves,
      });
    for (const burst of [1, 2, 3]) {
      const fake = fakeTransport();
      const store = makeTmuxStore();
      const shown = () => store.getModel().derived.activePaneId;
      store.reconcile(third('%1', 0));
      for (let i = 1; i <= burst; i++) {
        fake.setNextResult({ kind: 'ok', value: undefined });
        await fake.runtime.runPromise(
          store.dispatch(TmuxOp.SelectPane({ paneId: pid(PANES[i % 2]) })),
        );
      }
      const last = pid(PANES[burst % 2]);
      // Someone else's move that tmux made just ahead of the last of its own.
      store.reconcile(third('%3', burst));
      expect(shown(), `burst of ${burst}, a move from before it`).toBe(last);
      store.reconcile(third('%3', burst + 1));
      expect(shown(), `burst of ${burst}, a newer move`).toBe(pid('%3'));
    }
  });

  it('is held when a later move is asked for with the first already seen', async () => {
    const fake = fakeTransport();
    const store = makeTmuxStore();
    const select = async (pane: Pane) => {
      fake.setNextResult({ kind: 'ok', value: undefined });
      await fake.runtime.runPromise(store.dispatch(TmuxOp.SelectPane({ paneId: pid(pane) })));
    };
    store.reconcile(focused('%1', 7));
    await select('%2');
    await select('%1');
    store.reconcile(focused('%2', 8));
    await select('%2');

    store.reconcile(focused('%1', 9));
    expect(store.getModel().derived.activePaneId).toBe(pid('%2'));
    store.reconcile(focused('%2', 10));
    store.reconcile(focused('%1', 11));
    expect(store.getModel().derived.activePaneId).toBe(pid('%1'));
  });

  it('is left at once for the tab another client went back to', async () => {
    const on = (active: '@1' | '@2', moves: number) =>
      wireSession({
        panes: [
          wirePane({ tmux_id: pid('%1'), window_id: wid('@1'), active: active === '@1' }),
          wirePane({ tmux_id: pid('%2'), window_id: wid('@2'), active: active === '@2' }),
        ],
        windows: [
          wireWindow({ id: wid('@1'), index: 1, active: active === '@1' }),
          wireWindow({ id: wid('@2'), index: 2, active: active === '@2' }),
        ],
        active_window_id: wid(active),
        active_pane_id: pid(active === '@1' ? '%1' : '%2'),
        focus_rev: moves,
      });
    const fake = fakeTransport();
    const store = makeTmuxStore();
    store.reconcile(on('@1', 3));
    fake.setNextResult({ kind: 'ok', value: undefined });
    await fake.runtime.runPromise(store.dispatch(TmuxOp.SelectWindow({ target: wid('@2') })));

    store.reconcile(on('@1', 3));
    expect(store.getModel().derived.activeWindowId).toBe(wid('@2'));
    store.reconcile(on('@1', 5));
    expect(store.getModel().derived.activeWindowId).toBe(wid('@1'));
  });

  it('is not let go of, nor counted twice, by a key that has nowhere to go', async () => {
    const side = (active: Pane, moves: number) =>
      wireSession({
        panes: PANES.map((id, i) =>
          wirePane({ tmux_id: pid(id), active: id === active, x: i * 41, width: 40 - i }),
        ),
        active_pane_id: pid(active),
        focus_rev: moves,
      });
    const nowhere = [
      TmuxOp.Navigate({ direction: 'R', script: true }),
      TmuxOp.Navigate({ direction: 'U', script: true }),
      TmuxOp.SelectPane({ paneId: pid('%2') }),
      TmuxOp.SelectWindow({ target: wid('@0') }),
    ];
    for (const op of nowhere) {
      for (const before of [0, 1, 2]) {
        for (const after of [0, 1, 2]) {
          const fake = fakeTransport();
          const store = makeTmuxStore();
          const shown = () => store.getModel().derived.activePaneId;
          const send = async (sent: TmuxOp) => {
            fake.setNextResult({ kind: 'ok', value: undefined });
            await fake.runtime.runPromise(store.dispatch(sent));
          };
          const label = `${JSON.stringify(op)}, ${before} before and ${after} after the move`;

          // At the right edge, where the key goes nowhere, by a move from the left.
          store.reconcile(side('%2', 5));
          for (let i = 0; i < before; i++) await send(op);
          await send(TmuxOp.Navigate({ direction: 'L', script: true }));
          await send(TmuxOp.Navigate({ direction: 'R', script: true }));
          for (let i = 0; i < after; i++) {
            await send(op);
            expect(shown(), label).toBe(pid('%2'));
          }
          store.reconcile(side('%1', 6));
          expect(shown(), `${label}, an older state`).toBe(pid('%2'));
          store.reconcile(side('%2', 7));
          store.reconcile(side('%1', 8));
          expect(shown(), `${label}, moved back elsewhere`).toBe(pid('%1'));
        }
      }
    }
  });
});
