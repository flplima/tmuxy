import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActor, sendTo, setup } from 'xstate';
import { dragMachine, SWAP_DWELL_MS } from '../dragMachine';
import type { DragMachineEvent, DragState } from '../../types/domain';
import type { TmuxPane } from '../../../domain/client';
import { centeringOffset, gridExtent, gridPixelSize, paneBox } from '../../../domain/paneGeometry';
import { NO_SLACK } from '../../../domain/paneSlack';
import { toTmuxCommand, type TmuxOp } from '../../../domain/commands';
import { pid, wid } from '../../../test/wire';
import { STACK_PANES, STACK_TREE, stackPanes, stackTree } from '../../../test/stackPanes';
import { stackDragOf, type StackDrag } from '../stackDrop';
import { stackJoinDragOf } from '../stackShift';

const CW = 10;
const CH = 20;
const CONTAINER_WIDTH = 1000;

const last = <T>(xs: T[]): T => xs[xs.length - 1];

const pane = (id: string, x: number, width: number): TmuxPane =>
  ({ tmuxId: pid(id), windowId: wid('@1'), x, y: 1, width, height: 20 }) as TmuxPane;

type ParentEvent =
  | { type: 'DRAG_STATE_UPDATE'; drag: DragState | null }
  | { type: 'DISPATCH_OP'; op: TmuxOp }
  | { type: 'FORWARD'; inner: DragMachineEvent };

/** A parent that forwards drag events to the machine and records what it reports back. */
function startDrag(
  panes: TmuxPane[],
  memberDrag = false,
  stack: StackDrag | null = null,
  stackJoin: StackDrag | null = null,
) {
  const updates: (DragState | null)[] = [];
  const ops: TmuxOp[] = [];
  const parent = setup({
    types: { events: {} as ParentEvent },
    actors: { drag: dragMachine },
  }).createMachine({
    invoke: { id: 'drag', src: 'drag' },
    on: {
      DRAG_STATE_UPDATE: { actions: ({ event }) => updates.push(event.drag) },
      DISPATCH_OP: { actions: ({ event }) => ops.push(event.op) },
      FORWARD: { actions: sendTo('drag', ({ event }) => event.inner) },
    },
  });
  const actor = createActor(parent).start();
  const send = (inner: DragMachineEvent) => actor.send({ type: 'FORWARD', inner });
  send({
    type: 'DRAG_START',
    paneId: panes[0].tmuxId,
    startX: 0,
    startY: 0,
    panes,
    charWidth: CW,
    charHeight: CH,
    containerWidth: CONTAINER_WIDTH,
    containerLeft: 0,
    containerTop: 0,
    tabStrip: null,
    paneWindowId: wid('@1'),
    panesInWindow: panes.length,
    groups: {},
    slack: NO_SLACK,
    memberDrag,
    stack,
    stackJoin,
  });
  return { send, updates, ops, stop: () => actor.stop() };
}

describe('a pane drag hit-tests the grid PaneLayout draws', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('swaps with the pane under the pointer in its drawn box, and keeps its origin through the swap', () => {
    const panes = [pane('%1', 0, 40), pane('%2', 41, 38)];
    // PaneLayout's origin: the active window's extent, centred in the container.
    const grid = gridPixelSize(gridExtent(panes, null, { cols: 0, rows: 0 }).cols, 21, CW, CH);
    const drawn = centeringOffset(CONTAINER_WIDTH, grid.width);
    const target = paneBox(panes[1], CW, CH, drawn.x, drawn.y);
    const { send, updates, ops, stop } = startDrag(panes);
    expect(last(updates)?.origin).toEqual(drawn);

    // Just left of the drawn box is the dragged pane's own: nothing to swap.
    send({ type: 'DRAG_MOVE', clientX: target.left - 1, clientY: target.top + 30, shift: false });
    vi.advanceTimersByTime(SWAP_DWELL_MS);
    expect(ops).toEqual([]);

    // Just inside the drawn box, below its header (a header is a group drop).
    send({
      type: 'DRAG_MOVE',
      clientX: target.left + 1,
      clientY: target.top + CH + 1,
      shift: false,
    });
    vi.advanceTimersByTime(SWAP_DWELL_MS);
    expect(ops.map(toTmuxCommand)).toEqual([expect.stringContaining('swap-pane')]);
    expect(last(updates)?.targetPaneId).toBe(pid('%2'));
    expect(last(updates)?.origin).toEqual(drawn);
    stop();
  });
});

describe('a Shift drag is about the group, never a swap', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const panes = [pane('%1', 0, 40), pane('%2', 41, 38)];
  const grid = gridPixelSize(gridExtent(panes, null, { cols: 0, rows: 0 }).cols, 21, CW, CH);
  const drawn = centeringOffset(CONTAINER_WIDTH, grid.width);
  const target = paneBox(panes[1], CW, CH, drawn.x, drawn.y);
  const middle = {
    clientX: target.left + target.width / 2,
    clientY: target.top + target.height / 2,
  };

  it('joins the pane under the pointer, anywhere on it, on release, and swaps nothing', () => {
    const { send, updates, ops, stop } = startDrag(panes);
    send({ type: 'DRAG_MOVE', ...middle, shift: true });
    vi.advanceTimersByTime(SWAP_DWELL_MS * 2);
    expect(ops).toEqual([]);
    expect(last(updates)).toMatchObject({
      shift: true,
      groupDrop: { kind: 'join', anchorPaneId: pid('%2'), index: 1 },
    });
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual([expect.stringContaining('pane-group join %1 %2 1')]);
    stop();
  });

  it('letting Shift go over the pane is a plain drag again: the join goes, a swap waits', () => {
    const { send, updates, ops, stop } = startDrag(panes);
    send({ type: 'DRAG_MOVE', ...middle, shift: true });
    send({ type: 'DRAG_MOVE', ...middle, shift: false });
    expect(last(updates)).toMatchObject({ shift: false, groupDrop: null });
    vi.advanceTimersByTime(SWAP_DWELL_MS);
    expect(ops.map(toTmuxCommand)).toEqual([expect.stringContaining('swap-pane')]);
    stop();
  });

  it('a parked member leaves beside the pane on the side under the pointer, even over its header', () => {
    // The member is parked: only the pane it would leave beside is on screen.
    const { send, updates, ops, stop } = startDrag([pane('%7', 0, 40), panes[1]], true);
    send({
      type: 'DRAG_MOVE',
      clientX: target.left + target.width - 2,
      clientY: target.top + CH / 2,
      shift: true,
    });
    expect(last(updates)).toMatchObject({
      shift: true,
      groupDrop: null,
      targetPaneId: pid('%2'),
      leaveSide: 'right',
    });
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual([
      expect.stringContaining('pane-group leave %7 --beside %2 right'),
    ]);
    stop();
  });
});

describe('a folded card dragged in its fold area moves, never swaps', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // The tests' stack, the card of lint | test dragged by its right half.
  const byRight = (p: TmuxPane) => (p.tmuxId === pid('%5') ? 0 : 1);
  const panes = [...STACK_PANES].sort((a, b) => byRight(a) - byRight(b));
  const stack = stackDragOf(STACK_TREE, STACK_PANES, pid('%5'))!;
  const grid = gridPixelSize(gridExtent(panes, null, { cols: 0, rows: 0 }).cols, 1, CW, CH);
  const drawn = centeringOffset(CONTAINER_WIDTH, grid.width);
  const box = (id: string) =>
    paneBox(panes.find((p) => p.tmuxId === pid(id))!, CW, CH, drawn.x, drawn.y);
  const at = (id: string, dy: number) => ({
    clientX: box(id).left + 40,
    clientY: box(id).top + dy,
    shift: false,
  });

  it('shows the slot it would take while it rests anywhere, and moves the row there on release', () => {
    const { send, updates, ops, stop } = startDrag(panes, false, stack);
    // Over the edge of the card above logs, resting longer than a swap would wait.
    send({ type: 'DRAG_MOVE', ...at('%1', 1) });
    vi.advanceTimersByTime(SWAP_DWELL_MS * 2);
    expect(ops).toEqual([]);
    expect(last(updates)?.stackSlot?.slot).toBe(1);
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual(['tmuxy-stack-move %5 1']);
    stop();
  });

  it('leaves the fold area to today’s drag: resting on the open row swaps', () => {
    const { send, updates, ops, stop } = startDrag(panes, false, stack);
    send({ type: 'DRAG_MOVE', ...at('%1', 1) });
    send({ type: 'DRAG_MOVE', ...at('%3', 5 * CH) });
    expect(last(updates)?.stackSlot).toBeNull();
    vi.advanceTimersByTime(SWAP_DWELL_MS);
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual(['swap-pane -d -s %5 -t %3']);
    stop();
  });
});

describe('a Shift drag in a stack leaves it or joins it, on release', () => {
  /** The pointer on pane `id` of `panes`, at `fx`, `fy` of its drawn box. */
  const pointer = (panes: TmuxPane[], id: string, fx: number, fy: number, shift = true) => {
    const grid = gridPixelSize(gridExtent(panes, null, { cols: 0, rows: 0 }).cols, 1, CW, CH);
    const drawn = centeringOffset(CONTAINER_WIDTH, grid.width);
    const b = paneBox(panes.find((p) => p.tmuxId === pid(id))!, CW, CH, drawn.x, drawn.y);
    return { clientX: b.left + b.width * fx, clientY: b.top + b.height * fy, shift };
  };
  /** `panes` with `id` first: the pane the drag starts on. */
  const draggedFirst = (panes: TmuxPane[], id: string) => [
    ...panes.filter((p) => p.tmuxId === pid(id)),
    ...panes.filter((p) => p.tmuxId !== pid(id)),
  ];

  it('takes a card out beside the open pane, on the half under the pointer', () => {
    const panes = draggedFirst(STACK_PANES, '%1');
    const card = stackDragOf(STACK_TREE, STACK_PANES, pid('%1'));
    const { send, updates, ops, stop } = startDrag(panes, false, card);
    send({ type: 'DRAG_MOVE', ...pointer(panes, '%3', 0.8, 0.5) });
    expect(last(updates)?.stackShift).toEqual({
      kind: 'leave',
      targetId: pid('%3'),
      side: 'right',
    });
    // Shift let go: no leave, and no swap until the pointer rests.
    send({ type: 'DRAG_MOVE', ...pointer(panes, '%3', 0.8, 0.5, false) });
    expect(last(updates)?.stackShift).toBeNull();
    send({ type: 'DRAG_MOVE', ...pointer(panes, '%3', 0.8, 0.5) });
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual(['tmuxy-stack-leave %1 %3 right']);
    stop();
  });

  it('folds a pane of the open row into the fold area at the slot under the pointer', () => {
    const rows = [['%0'], ['%1'], ['%3', '%2']];
    const split = stackPanes(rows);
    const panes = draggedFirst(split, '%2');
    const open = stackJoinDragOf(stackTree(rows), split, pid('%2'));
    const { send, updates, ops, stop } = startDrag(panes, false, null, open);
    send({ type: 'DRAG_MOVE', ...pointer(panes, '%1', 0.5, 0) });
    expect(last(updates)?.stackShift).toEqual({ kind: 'join', slot: 1 });
    send({ type: 'DRAG_END' });
    expect(ops.map(toTmuxCommand)).toEqual(['tmuxy-stack-join %2 1']);
    stop();
  });
});
