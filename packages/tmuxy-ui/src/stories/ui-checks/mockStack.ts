/**
 * A stack in the mock: a tab's rows stacked (`@tmuxy-collapsible`), every row
 * but the active one folded to its header (`isCollapsedPane`). The stack
 * look (`mockStack.css`) draws each folded row a little narrower and fainter
 * the further it is from the open one, as cards stacked behind it; this
 * works out how far back each one is.
 */

import { isCollapsedPane } from '../../domain/paneGeometry';

/** Every mock is a stack: a one-row pane is a folded row. */
const folded = (pane: Cells) => isCollapsedPane(pane, true);
import { STACK_STEPS } from '../../domain/stackFold';

interface Cells {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const sharesColumns = (a: Cells, b: Cells) => a.x < b.x + b.width && b.x < a.x + a.width;

/**
 * A folded row's step back: 1 next to the open row of its column, one more
 * for each folded row between them, at most `STACK_STEPS`. An open row is
 * 1 too: the step it is drawn at if it folds while the mock moves.
 */
function stepBack(pane: Cells, panes: Cells[]): number {
  const column = panes.filter((p) => p !== pane && sharesColumns(p, pane));
  const open = column.filter((p) => !folded(p));
  if (!folded(pane) || open.length === 0) return 1;
  const near = open.reduce((a, b) => (Math.abs(a.y - pane.y) <= Math.abs(b.y - pane.y) ? a : b));
  const [top, bottom] = [Math.min(pane.y, near.y), Math.max(pane.y, near.y)];
  const between = column.filter((p) => folded(p) && p.y > top && p.y < bottom).length;
  return Math.min(between + 1, STACK_STEPS);
}

/** Each pane's step back, by id; null when no row of the scene is folded, so it has no stack. */
export function stackSteps(panes: Cells[]): Map<string, number> | null {
  if (!panes.some(folded)) return null;
  return new Map(panes.map((p) => [p.id, stepBack(p, panes)]));
}
