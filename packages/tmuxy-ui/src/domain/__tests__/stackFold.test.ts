import { describe, expect, it } from 'vitest';
import {
  FOLD_ROWS,
  foldOf,
  foldRoom,
  foldRows,
  foldStack,
  foldStep,
  MAX_EDGES,
  stackFade,
  stackInset,
} from '../stackFold';
import { drawPanes } from '../layoutViews';
import { gridExtent, paneBox } from '../paneGeometry';
import { PaneId, WindowId } from '../ids';
import type { PaneTree } from '../wire';
import { pid } from '../../test/wire';
import { stackPanes, stackTree } from '../../test/stackPanes';

const sum = (rows: number[]) => rows.reduce((a, b) => a + b, 0);

describe('foldRows', () => {
  it('gives the folded cards exactly two rows, however many there are', () => {
    for (let above = 0; above <= 9; above++) {
      for (let below = 0; below <= 9; below++) {
        if (above + below === 0) continue;
        const { above: a, below: b } = foldRows(above, below);
        expect(a).toHaveLength(above);
        expect(b).toHaveLength(below);
        expect(sum([...a, ...b])).toBe(FOLD_ROWS);
      }
    }
  });

  it('gives no rows when nothing is folded', () => {
    expect(foldRows(0, 0)).toEqual({ above: [], below: [] });
  });

  it('gives a lone folded card both rows', () => {
    expect(foldRows(1, 0).above).toEqual([2]);
    expect(foldRows(0, 1).below).toEqual([2]);
  });

  it('keeps the order: the nearest card is next to the open row, the edges further out', () => {
    expect(foldRows(3, 0).above).toEqual([0.375, 0.375, 1.25]);
    expect(foldRows(0, 3).below).toEqual([1.25, 0.375, 0.375]);
  });

  it('draws the nearest card largest, with room for its header', () => {
    for (let n = 2; n <= 9; n++) {
      const rows = foldRows(n, 0).above;
      const nearest = rows[rows.length - 1];
      expect(nearest).toBeGreaterThanOrEqual(1);
      for (const r of rows.slice(0, -1)) expect(r).toBeLessThan(nearest);
    }
  });

  it('shares five folded cards as one card of a row and a quarter and four edges of 3/16', () => {
    expect(foldRows(5, 0).above).toEqual([0.1875, 0.1875, 0.1875, 0.1875, 1.25]);
  });

  it('tucks the cards past the last edge behind it', () => {
    const rows = foldRows(MAX_EDGES + 3, 0).above;
    expect(rows.slice(0, 2)).toEqual([0, 0]);
    expect(rows.filter((r) => r > 0)).toHaveLength(MAX_EDGES + 1);
  });

  it('gives each side one row when cards are folded above and below the open row', () => {
    expect(foldRows(1, 1)).toEqual({ above: [1], below: [1] });
    expect(foldRows(3, 2)).toEqual({ above: [0, 0, 1], below: [1, 0] });
  });
});

describe('foldStep', () => {
  it('counts the nearest card as one step back, and stops at the last edge', () => {
    expect([0, 1, 2, 4, 7].map(foldStep)).toEqual([1, 2, 3, 5, 5]);
  });
});

const pane = (id: string, y: number, height: number, x = 0, width = 80) => ({
  tmuxId: PaneId.make(id),
  windowId: WindowId.make('@0'),
  x,
  y,
  width,
  height,
});

/** `n` full-width rows of a window `rows` tall as tmux reports them, row `open` open. */
function stack(n: number, open: number, rows: number) {
  const folded = n - 1;
  const openHeight = rows - 1 - 2 * folded;
  let y = 1;
  return Array.from({ length: n }, (_, k) => {
    const p = pane(`%${k}`, y, k === open ? openHeight : 1);
    y += p.height + 1;
    return p;
  });
}

const rowsTree = (ids: PaneTree[]): PaneTree => ({ vertical: true, children: ids });
const treeOf = (n: number) => rowsTree(Array.from({ length: n }, (_, k) => PaneId.make(`%${k}`)));

describe('foldStack', () => {
  it('draws five folded rows in the two-row band over an open row of the screen less two', () => {
    // 40 rows on screen, 5 folded: tmux's window is 48 rows, the open pane 37 lines.
    const shown = foldStack(stack(6, 5, 48), treeOf(6));
    const open = shown[5];
    expect(open).toMatchObject({ y: 3, height: 37 });
    expect(foldOf(open)).toBeUndefined();
    expect(gridExtent(shown, null, { cols: 0, rows: 0 })).toEqual({ cols: 80, rows: 40 });
    const folds = shown.slice(0, 5).map((p) => foldOf(p)!);
    expect(folds.map((f) => f.rows)).toEqual([0.1875, 0.1875, 0.1875, 0.1875, 1.25]);
    expect(folds.map((f) => f.row)).toEqual([0, 0.1875, 0.375, 0.5625, 0.75]);
    expect(folds.map((f) => f.step)).toEqual([5, 4, 3, 2, 1]);
  });

  it('puts the band under the open row when the top row is open', () => {
    const shown = foldStack(stack(4, 0, 28), treeOf(4));
    expect(shown[0]).toMatchObject({ y: 1, height: 21 });
    expect(shown.slice(1).map((p) => foldOf(p)!.row)).toEqual([22, 23.25, 23.625]);
    expect(gridExtent(shown, null, { cols: 0, rows: 0 }).rows).toBe(24);
  });

  it('gives each side one row when rows are folded above and below the open one', () => {
    const shown = foldStack(stack(3, 1, 24), treeOf(3));
    expect(foldOf(shown[0])).toMatchObject({ row: 0, rows: 1, step: 1 });
    expect(shown[1]).toMatchObject({ y: 2, height: 19 });
    expect(foldOf(shown[2])).toMatchObject({ row: 21, rows: 1, step: 1 });
  });

  it('draws the boxes from the band, not from tmux lines', () => {
    const [card] = foldStack(stack(4, 3, 28), treeOf(4));
    expect(paneBox(card, 10, 20)).toEqual({ left: -5, top: 0, width: 810, height: 0.375 * 20 });
  });

  it('marks the halves of a folded row of two panes side by side', () => {
    const panes = [pane('%0', 1, 1, 0, 40), pane('%1', 1, 1, 41, 39), pane('%2', 3, 21)];
    const tree = rowsTree([
      { vertical: false, children: [PaneId.make('%0'), PaneId.make('%1')] },
      PaneId.make('%2'),
    ]);
    const [left, right] = foldStack(panes, tree);
    expect(foldOf(left)).toMatchObject({ half: 'left', rows: 2 });
    expect(foldOf(right)).toMatchObject({ half: 'right', rows: 2 });
  });

  it('leaves a window that is not a stack in shape as tmux has it', () => {
    const even = [pane('%0', 1, 10), pane('%1', 12, 11)];
    expect(foldStack(even, treeOf(2))).toBe(even);
    const one = [pane('%0', 1, 23)];
    expect(foldStack(one, PaneId.make('%0'))).toBe(one);
  });

  it('keeps a pane that did not move the same object', () => {
    const panes = stack(4, 3, 28);
    const first = foldStack(panes, treeOf(4));
    const again = foldStack(panes, treeOf(4));
    first.forEach((p, i) => expect(again[i]).toBe(p));
  });
});

describe('drawPanes', () => {
  it('maps only stacked windows that are not zoomed', () => {
    const panes = stack(4, 3, 28);
    const window = { id: '@0', paneTree: treeOf(4) };
    expect(drawPanes(panes, [window])).toEqual(panes);
    expect(drawPanes(panes, [{ ...window, collapsible: true, zoomed: true }])).toEqual(panes);
    expect(foldOf(drawPanes(panes, [{ ...window, collapsible: true }])[0])).toBeDefined();
  });
});

describe('stackInset and stackFade', () => {
  it('stand a card in 12px a step and draw it at 0.8 of the one in front', () => {
    expect([1, 2, 3, 4, 5].map(stackInset)).toEqual([12, 24, 36, 48, 60]);
    expect([1, 2, 3, 4, 5].map((s) => Number(stackFade(s).toFixed(2)))).toEqual([
      0.8, 0.64, 0.51, 0.41, 0.33,
    ]);
  });
});

describe('foldRoom', () => {
  it('draws the cards where a pane joining at a slot puts them, and the card it takes', () => {
    const before = stackPanes([['%0'], ['%1'], ['%3', '%2']]);
    const after = stackPanes([['%0'], ['%2'], ['%1'], ['%3']]);
    const room = foldRoom(before, stackTree([['%0'], ['%1'], ['%3', '%2']]), 1)!;
    const cardAfter = (id: string) => foldOf(after.find((p) => p.tmuxId === pid(id))!);
    expect(room.folds.get(pid('%0'))).toEqual(cardAfter('%0'));
    expect(room.folds.get(pid('%1'))).toEqual(cardAfter('%1'));
    expect(room.card).toEqual(cardAfter('%2'));
    // The open row is not a card.
    expect(room.folds.has(pid('%3'))).toBe(false);
  });

  it('is nothing for a window that is not rows', () => {
    expect(foldRoom(stackPanes([['%0'], ['%1']]), null, 0)).toBeNull();
  });
});
