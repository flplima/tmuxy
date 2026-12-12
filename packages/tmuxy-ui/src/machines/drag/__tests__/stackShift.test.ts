import { describe, expect, it } from 'vitest';
import { stackShiftAt, stackJoinDragOf, stackShiftOp } from '../stackShift';
import { stackDragOf, type DrawnGrid } from '../stackDrop';
import { paneBox } from '../../../domain/paneGeometry';
import { toTmuxCommand } from '../../../domain/commands';
import { pid } from '../../../test/wire';
import { STACK_PANES, STACK_TREE, stackPanes, stackTree } from '../../../test/stackPanes';

const CW = 10;
const CH = 20;
const grid = (panes: typeof STACK_PANES): DrawnGrid => ({
  panes,
  charWidth: CW,
  charHeight: CH,
  origin: { x: 0, y: 0 },
});
const boxIn = (panes: typeof STACK_PANES, id: string) =>
  paneBox(panes.find((p) => p.tmuxId === pid(id))!, CW, CH);

/** shell | tests open under build and logs. */
const SPLIT_ROWS = [['%0'], ['%1'], ['%3', '%2']];
const SPLIT = stackPanes(SPLIT_ROWS);
const SPLIT_TREE = stackTree(SPLIT_ROWS);

describe('a Shift drag in a stack', () => {
  it('takes a card onto the open row to the half of the pane under the pointer', () => {
    const card = stackDragOf(STACK_TREE, STACK_PANES, pid('%0'));
    const shell = boxIn(STACK_PANES, '%3');
    const right = { x: shell.left + shell.width * 0.8, y: shell.top + shell.height / 2 };
    const shift = stackShiftAt(card, null, grid(STACK_PANES), pid('%3'), right.x, right.y);
    expect(shift).toEqual({ kind: 'leave', targetId: pid('%3'), side: 'right' });
    expect(toTmuxCommand(stackShiftOp(shift!, pid('%0')))).toBe('tmuxy-stack-leave %0 %3 right');
    // Over another card it is no leave.
    expect(stackShiftAt(card, null, grid(STACK_PANES), pid('%1'), 40, 10)).toBeNull();
  });

  it('leaves a row of two to its own drag: only a row of one pane leaves', () => {
    const pair = stackDragOf(STACK_TREE, STACK_PANES, pid('%5'));
    const shell = boxIn(STACK_PANES, '%3');
    const mid = { x: shell.left + shell.width * 0.8, y: shell.top + 40 };
    expect(stackShiftAt(pair, null, grid(STACK_PANES), pid('%3'), mid.x, mid.y)).toBeNull();
  });

  it('takes a pane of the open row into the fold area at the slot nearest the pointer', () => {
    const open = stackJoinDragOf(SPLIT_TREE, SPLIT, pid('%2'));
    expect(open).toEqual({ rows: SPLIT_ROWS.map((r) => r.map(pid)), from: 2 });
    const logs = boxIn(SPLIT, '%1');
    const shift = stackShiftAt(null, open, grid(SPLIT), null, logs.left + 40, logs.top + 1);
    expect(shift).toEqual({ kind: 'join', slot: 1 });
    expect(toTmuxCommand(stackShiftOp(shift!, pid('%2')))).toBe('tmuxy-stack-join %2 1');
    // Over the open row it joins nothing.
    const tests = boxIn(SPLIT, '%2');
    expect(stackShiftAt(null, open, grid(SPLIT), null, tests.left + 40, tests.top + 80)).toBeNull();
  });

  it('never folds the open row’s only pane, nor a card, into the fold area', () => {
    expect(stackJoinDragOf(STACK_TREE, STACK_PANES, pid('%3'))).toBeNull();
    expect(stackJoinDragOf(SPLIT_TREE, SPLIT, pid('%0'))).toBeNull();
    expect(stackJoinDragOf(null, SPLIT, pid('%2'))).toBeNull();
  });
});
