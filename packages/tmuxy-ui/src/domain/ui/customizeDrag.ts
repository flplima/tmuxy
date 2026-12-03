/**
 * Drag and drop in View > Customize: which rows a pointer can pick up, which
 * areas take the row, where in a list it lands, and the one edit a drop
 * makes. A drop sends the edit a button sends: `move` for a placed row (or
 * an unplaced one shown in another bar, as Add does), `unhide` into the area
 * for an unplaced one, each with the place it was dropped at.
 */

import {
  addEdit,
  customizeArea,
  isMenuArea,
  moveEdit,
  moveTargets,
  type CustomizeRow,
} from './customize';
import { isUiAreaPinned, type UiAreaId, type UiLayout, type UiLayoutEdit } from './layout';

/** The row a pointer holds: from an area's list (`placed`) or its "Add an item" list. */
export interface DragSource {
  readonly area: UiAreaId;
  readonly row: CustomizeRow;
  readonly placed: boolean;
}

/**
 * Whether a row has a grip. A menu's rows only hide and show, what
 * `ui.toml` sets does not move, and a hidden row comes back with Show.
 */
export function canDrag(area: UiAreaId, row: CustomizeRow): boolean {
  return !isMenuArea(area) && !row.locked && !row.hidden;
}

/**
 * The areas that take a drop of `source`: a placed row's own list and every
 * area its Move to offers; an unplaced row only the list it is offered to.
 */
export function dropTargets(layout: UiLayout, source: DragSource): readonly UiAreaId[] {
  if (!canDrag(source.area, source.row) || isUiAreaPinned(layout, source.area)) return [];
  if (!source.placed) return [source.area];
  return [source.area, ...moveTargets(layout, source.area, source.row.id)];
}

/**
 * The slot a pointer at `y` names in a list whose rows (the held one left
 * out) have their vertical centres at `centers`, top to bottom: how many
 * rows end up above the dropped one.
 */
export function slotAt(centers: readonly number[], y: number): number {
  const below = centers.findIndex((center) => y < center);
  return below < 0 ? centers.length : below;
}

/** Where a row dropped at `slot` of `others` goes: after the nearest shown row above it, else first. */
function placeAt(others: readonly CustomizeRow[], slot: number): Partial<UiLayoutEdit> {
  for (let i = Math.min(slot, others.length) - 1; i >= 0; i--) {
    const above = others[i];
    if (above && !above.hidden) return { after: above.id };
  }
  return others.some((other) => !other.hidden) ? { first: true } : {};
}

/**
 * The edit a drop of `source` at `slot` of `target`'s list makes, `slot`
 * counting that list's rows without the held one. Null when the area
 * refuses the row, or the drop puts it back where it was.
 */
export function dropEdit(
  layout: UiLayout,
  source: DragSource,
  target: UiAreaId,
  slot: number,
): UiLayoutEdit | null {
  if (!dropTargets(layout, source).includes(target)) return null;
  const rows = customizeArea(layout, target).rows;
  const id = source.row.id;
  if (source.placed && target === source.area && rows.findIndex((r) => r.id === id) === slot) {
    return null;
  }
  const at = placeAt(
    rows.filter((r) => r.id !== id),
    slot,
  );
  const edit = source.placed ? moveEdit(target, id) : addEdit(target, source.row);
  return { ...edit, ...at };
}
