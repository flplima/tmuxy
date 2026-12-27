/**
 * A folded card dragged among the cards of its stack's fold area
 * (domain/stackFold.ts): no swap, a move. It goes to the slot between two
 * cards nearest the pointer, so a card a thin edge wide needs no aim. A row
 * of panes side by side is one card: dragged by any of them, it moves whole.
 * The core's side of it is `layout::row_move`.
 */

import type { PaneId } from './ids';
import type { DragScene, LayoutDrag, LayoutDrop } from './layoutDrag';
import { cellsOf } from './paneGeometry';
import { hasOwnBox } from './paneLook';
import { firstLevelRows } from './stackFold';

interface RowBox {
  ids: PaneId[];
  left: number;
  right: number;
  top: number;
  bottom: number;
  folded: boolean;
}

/** The stack's rows as drawn, top to bottom; null when the window is not rows, or a pane is missing. */
function rowBoxes({ panes, tree }: DragScene): RowBox[] | null {
  const rows = firstLevelRows(tree)?.map((ids) => {
    const own = ids.flatMap((id) => panes.find((p) => p.tmuxId === id) ?? []);
    if (own.length !== ids.length) return null;
    const cells = own.map(cellsOf);
    return {
      ids,
      // A pane reaches half a cell past its text on each side.
      left: Math.min(...cells.map((c) => c.x)) - 0.5,
      right: Math.max(...cells.map((c) => c.x + c.width)) + 0.5,
      top: Math.min(...cells.map((c) => c.y)),
      bottom: Math.max(...cells.map((c) => c.y + c.height)),
      folded: own.every(hasOwnBox),
    };
  });
  return rows?.every((row) => row !== null) ? rows : null;
}

/** The run of folded rows under `at`, half a row of give above and below: its first row, and one past its last. */
function runAt(rows: RowBox[], at: { x: number; y: number }): [number, number] | null {
  for (let first = 0; first < rows.length; first++) {
    if (!rows[first].folded) continue;
    let end = first + 1;
    while (end < rows.length && rows[end].folded) end++;
    const { left, right, top } = rows[first];
    const over = at.y >= top - 0.5 && at.y < rows[end - 1].bottom + 0.5;
    if (over && at.x >= left && at.x < right) return [first, end];
    first = end;
  }
  return null;
}

/** The slot nearest `at` between, above or below the cards it is over, the open row's edge included. */
function drop(scene: DragScene, at: { x: number; y: number }): LayoutDrop | null {
  const rows = rowBoxes(scene);
  const run = rows && runAt(rows, at);
  if (!run) return null;
  const edge = (slot: number) => (slot < rows.length ? rows[slot].top : rows[slot - 1].bottom);
  let [slot] = run;
  for (let s = slot + 1; s <= run[1]; s++) {
    if (Math.abs(edge(s) - at.y) < Math.abs(edge(slot) - at.y)) slot = s;
  }
  // Either side of the dragged row itself moves nothing.
  const from = rows.findIndex((row) => row.ids.includes(scene.dragged));
  if (slot === from || slot === from + 1) return null;
  const last = slot === rows.length;
  return {
    place: slot,
    line: { along: rows[last ? slot - 1 : slot].ids, edge: last ? 'bottom' : 'top' },
  };
}

export const stackDrag: LayoutDrag = {
  lifts: ({ panes, tree, dragged }) => {
    const card = panes.some((p) => p.tmuxId === dragged && hasOwnBox(p));
    return (card && firstLevelRows(tree)?.find((row) => row.includes(dragged))) || null;
  },
  drop,
};
