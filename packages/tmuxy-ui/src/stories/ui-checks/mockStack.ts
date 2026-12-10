/**
 * A stack in the mock: a tab's rows stacked (`@tmuxy-collapsible`), every row
 * but the active one folded to its header (`isCollapsedPane`). The proposed
 * look (`aheadLook.css`) draws each folded row a little narrower and fainter
 * the further it is from the open one, as cards stacked behind it; this
 * works out how far back each one is.
 */

import { isCollapsedPane } from '../../domain/paneGeometry';
import { MAX_EDGES } from './stackFold';

/** How many steps back a folded row can be drawn (the fold area's nearest card and its edges); one further back looks the same. */
const STACK_STEPS = MAX_EDGES + 1;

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
  const open = column.filter((p) => !isCollapsedPane(p));
  if (!isCollapsedPane(pane) || open.length === 0) return 1;
  const near = open.reduce((a, b) => (Math.abs(a.y - pane.y) <= Math.abs(b.y - pane.y) ? a : b));
  const [top, bottom] = [Math.min(pane.y, near.y), Math.max(pane.y, near.y)];
  const between = column.filter((p) => isCollapsedPane(p) && p.y > top && p.y < bottom).length;
  return Math.min(between + 1, STACK_STEPS);
}

/** Each pane's step back, by id; null when no row of the scene is folded, so it has no stack. */
export function stackSteps(panes: Cells[]): Map<string, number> | null {
  if (!panes.some(isCollapsedPane)) return null;
  return new Map(panes.map((p) => [p.id, stepBack(p, panes)]));
}
