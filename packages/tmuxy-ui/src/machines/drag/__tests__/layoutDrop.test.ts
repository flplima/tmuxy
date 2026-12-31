import { describe, expect, it } from 'vitest';
import { layoutDragOf, layoutDropAt, DROP_LINE_PX, type DrawnGrid } from '../layoutDrop';
import { stackDrag } from '../../../domain/stackDrag';
import { STAYS, type LayoutDrag } from '../../../domain/layoutDrag';
import { paneBox } from '../../../domain/paneGeometry';
import { NO_SLACK } from '../../../domain/paneSlack';
import { pid } from '../../../test/wire';
import { STACK_PANES as PANES, STACK_TREE as TREE } from '../../../test/stackPanes';

const CW = 10;
const CH = 20;
const GRID: DrawnGrid = {
  panes: PANES,
  charWidth: CW,
  charHeight: CH,
  origin: { x: 0, y: 0 },
  slack: NO_SLACK,
};
const box = (id: string) => paneBox(PANES.find((p) => p.tmuxId === pid(id))!, CW, CH);
const inside = box('%0').left + 40;

/** The drop of the stack's card `id` with the pointer at `x`, `y`. */
const dropOf = (id: string, x: number, y: number, grid = GRID) =>
  layoutDropAt(layoutDragOf(stackDrag, TREE, PANES, pid(id))!, pid(id), grid, x, y);

describe('a folded card dragged among the cards', () => {
  it('lifts the row it belongs to, both halves of a row side by side; the open row is not one', () => {
    expect(layoutDragOf(stackDrag, TREE, PANES, pid('%5'))?.lifted).toEqual([pid('%4'), pid('%5')]);
    expect(layoutDragOf(stackDrag, TREE, PANES, pid('%3'))).toBeNull();
    const columns = { vertical: false, children: [pid('%0')] };
    expect(layoutDragOf(stackDrag, columns, PANES, pid('%0'))).toBeNull();
    expect(layoutDragOf(stackDrag, null, PANES, pid('%0'))).toBeNull();
  });

  it('shows the line at the slot nearest the pointer, as wide as the card under it', () => {
    const logs = box('%1');
    expect(dropOf('%4', inside, logs.top + 1)).toEqual({
      place: 1,
      line: { left: logs.left, top: logs.top - DROP_LINE_PX / 2, width: logs.width },
    });
    expect(dropOf('%4', inside, 0)).toMatchObject({ place: 0 });
  });

  it('takes the open row’s edge as the slot after the last card', () => {
    const shell = box('%3');
    expect(dropOf('%0', inside, shell.top + CH / 4)).toMatchObject({
      place: 3,
      line: { top: shell.top - DROP_LINE_PX / 2, width: shell.width },
    });
  });

  it('leaves the row alone where it already is, and has no drop off the fold area', () => {
    const own = box('%4');
    expect(dropOf('%4', inside, own.top + 1)).toBe(STAYS);
    expect(dropOf('%4', inside, own.top + own.height)).toBe(STAYS);
    // Well into the open row, and beside the grid.
    expect(dropOf('%4', inside, box('%3').top + 3 * CH)).toBeNull();
    expect(dropOf('%4', box('%0').left - 5, box('%1').top)).toBeNull();
  });
});

describe('a layout with drags of its own', () => {
  it('is told the pointer in cells, a card a theme’s padding has grown measured by its own box', () => {
    const at: { x: number; y: number }[] = [];
    const rules: LayoutDrag = {
      lifts: ({ dragged }) => [dragged],
      drop: (_scene, cell) => {
        at.push(cell);
        return { place: 7, line: { along: [pid('%3')], edge: 'bottom' } };
      },
    };
    const open = PANES.find((p) => p.tmuxId === pid('%3'))!;
    const slack = { beforeX: 0, extraX: 60, beforeY: 0, extraY: 30 };
    const grid = { ...GRID, slack: { ...NO_SLACK, panes: new Map([[pid('%3'), slack]]) } };
    const b = paneBox(open, CW, CH, 0, 0, slack);
    const drag = layoutDragOf(rules, TREE, PANES, pid('%0'))!;
    const drop = layoutDropAt(drag, pid('%0'), grid, b.left + b.width / 2, b.top + b.height / 2);
    // The middle of the pane, header row included, whatever the padding.
    expect(at).toEqual([{ x: open.x + open.width / 2, y: open.y - 1 + (open.height + 1) / 2 }]);
    expect(drop).toEqual({
      place: 7,
      line: { left: b.left, top: b.top + b.height - DROP_LINE_PX / 2, width: b.width },
    });
  });

  it('is dragged as any tab’s where it has no rules', () => {
    expect(layoutDragOf(undefined, TREE, PANES, pid('%0'))).toBeNull();
  });
});
