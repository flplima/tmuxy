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

export const STACK_TREE: PaneTree = {
  vertical: true,
  children: STACK_ROWS.map((row) =>
    row.length === 1 ? pid(row[0]) : { vertical: false, children: row.map(pid) },
  ),
};

function tmuxPanes(): TmuxPane[] {
  const openHeight = 24 + 2 * 2 - 1 - 2 * 3;
  let y = 1;
  return STACK_ROWS.flatMap((row, k) => {
    const height = k === STACK_ROWS.length - 1 ? openHeight : 1;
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

export const STACK_PANES: TmuxPane[] = foldStack(tmuxPanes(), STACK_TREE);
