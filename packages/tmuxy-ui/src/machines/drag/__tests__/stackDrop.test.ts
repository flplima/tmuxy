import { describe, expect, it } from 'vitest';
import { stackDragOf, stackMoveOp, stackSlotAt, SLOT_LINE_PX, type DrawnGrid } from '../stackDrop';
import { paneBox } from '../../../domain/paneGeometry';
import { toTmuxCommand } from '../../../domain/commands';
import { pid } from '../../../test/wire';
import { STACK_PANES, STACK_ROWS, STACK_TREE } from '../../../test/stackPanes';

const CW = 10;
const CH = 20;
const ROWS = STACK_ROWS;
const TREE = STACK_TREE;

const PANES = STACK_PANES;
const GRID: DrawnGrid = { panes: PANES, charWidth: CW, charHeight: CH, origin: { x: 0, y: 0 } };
const box = (id: string) => paneBox(PANES.find((p) => p.tmuxId === pid(id))!, CW, CH);
const inside = box('%0').left + 40;

describe('a folded card dragged among the cards', () => {
  it('is the row it belongs to, both halves of a row side by side; the open row is not one', () => {
    expect(stackDragOf(TREE, PANES, pid('%5'))).toEqual({
      rows: ROWS.map((row) => row.map(pid)),
      from: 2,
    });
    expect(stackDragOf(TREE, PANES, pid('%3'))).toBeNull();
    expect(stackDragOf({ vertical: false, children: [pid('%0')] }, PANES, pid('%0'))).toBeNull();
    expect(stackDragOf(null, PANES, pid('%0'))).toBeNull();
  });

  it('shows the line at the slot nearest the pointer, as wide as the card under it', () => {
    const drag = stackDragOf(TREE, PANES, pid('%4'))!;
    const logs = box('%1');
    const slot = stackSlotAt(drag, GRID, inside, logs.top + 1);
    expect(slot).toEqual({
      slot: 1,
      line: { left: logs.left, top: logs.top - SLOT_LINE_PX / 2, width: logs.width },
    });
    expect(stackSlotAt(drag, GRID, inside, 0)?.slot).toBe(0);
    expect(toTmuxCommand(stackMoveOp(slot!, pid('%4')))).toBe('tmuxy-stack-move %4 1');
  });

  it('takes the open row’s edge as the slot after the last card', () => {
    const drag = stackDragOf(TREE, PANES, pid('%0'))!;
    const shell = box('%3');
    expect(stackSlotAt(drag, GRID, inside, shell.top + CH / 4)).toMatchObject({
      slot: 3,
      line: { top: shell.top - SLOT_LINE_PX / 2, width: shell.width },
    });
  });

  it('shows no line where the row already is, nor off the fold area', () => {
    const drag = stackDragOf(TREE, PANES, pid('%4'))!;
    const own = box('%4');
    expect(stackSlotAt(drag, GRID, inside, own.top + 1)).toBeNull();
    expect(stackSlotAt(drag, GRID, inside, own.top + own.height)).toBeNull();
    // Well into the open row, and beside the grid.
    expect(stackSlotAt(drag, GRID, inside, box('%3').top + 3 * CH)).toBeNull();
    expect(stackSlotAt(drag, GRID, box('%0').left - 5, box('%1').top)).toBeNull();
  });
});
