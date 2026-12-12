/**
 * A stack at 80 x 24 for the drag tests, as tmux has it (each folded row a
 * line under its header, the window two lines taller for every folded row
 * past the first) and as the screen draws it (`foldStack`): build, logs and
 * a row of lint | test folded, shell open.
 */

import type { TmuxPane } from '../domain/client';
import type { PaneTree } from '../domain/wire';
import { foldStack } from '../domain/stackFold';
import { pid, wid } from './wire';

export const STACK_ROWS = [['%0'], ['%1'], ['%4', '%5'], ['%3']];

/** The tree of a stack's `rows`, top to bottom, a row of several side by side. */
export const stackTree = (rows: string[][]): PaneTree => ({
  vertical: true,
  children: rows.map((row) =>
    row.length === 1 ? pid(row[0]) : { vertical: false, children: row.map(pid) },
  ),
});

export const STACK_TREE: PaneTree = stackTree(STACK_ROWS);

/** The panes of a stack's `rows`, the last open, as tmux has them: its open row 24 - 3 lines. */
function tmuxPanes(rows: string[][]): TmuxPane[] {
  const openHeight = 24 - 3;
  let y = 1;
  return rows.flatMap((row, k) => {
    const height = k === rows.length - 1 ? openHeight : 1;
    const panes = row.map(
      (id, i) =>
        ({
          tmuxId: pid(id),
          windowId: wid('@1'),
          x: row.length === 1 ? 0 : i * 40,
          y,
          width: row.length === 1 ? 80 : 39 + i,
          height,
        }) as TmuxPane,
    );
    y += height + 1;
    return panes;
  });
}

/** A stack's `rows`, the last open, as the screen draws them (`foldStack`). */
export const stackPanes = (rows: string[][]): TmuxPane[] =>
  foldStack(tmuxPanes(rows), stackTree(rows));

export const STACK_PANES: TmuxPane[] = stackPanes(STACK_ROWS);
