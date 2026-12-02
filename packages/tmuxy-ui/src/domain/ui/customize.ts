/**
 * The Customize panel's model (docs/CUSTOMIZATION.md): per area, the items
 * in it, the ones it could take, and the change each button makes. Every
 * change is a `UiLayoutEdit`, the same edit `tmuxy ui hide`, `unhide`,
 * `move` and `reset` make, so the panel and the CLI write one state layer.
 *
 * What `ui.toml` sets is locked: shown, never changed.
 */

import { UI_AREA_TAKES } from '../tmuxyConstants.gen';
import { actionDef, isCoreActionId } from '../actions/registry';
import { phoneViewKind } from './phoneAreas';
import {
  isUiAreaPinned,
  isUiItemPinned,
  uiItem,
  type UiAreaId,
  type UiItem,
  type UiItemKind,
  type UiLayout,
  type UiLayoutEdit,
} from './layout';

/** A heading of the panel and the areas under it. */
interface CustomizeGroup {
  readonly title: string;
  readonly areas: readonly UiAreaId[];
}

/** The areas the panel offers, in the order it shows them. */
export const CUSTOMIZE_GROUPS: readonly CustomizeGroup[] = [
  { title: 'Status Line', areas: ['status.left', 'status.center', 'status.right'] },
  { title: 'Top Bar', areas: ['topbar.left', 'topbar.actions', 'topbar.right'] },
  { title: 'Tabs', areas: ['tab.left', 'tab.right'] },
  { title: 'Pane Headers', areas: ['pane-header.left', 'pane-header.right'] },
  { title: 'Overview Cards', areas: ['overview.card'] },
  { title: 'Sidebars', areas: ['sidebar.left', 'sidebar.right'] },
  { title: 'Phone', areas: ['phone.bottom', 'phone.keys'] },
  { title: 'Menus', areas: ['menu.app', 'menu.pane', 'menu.tab', 'menu.selection'] },
];

const PANEL_AREAS: readonly UiAreaId[] = CUSTOMIZE_GROUPS.flatMap((g) => g.areas);

/** One item as the panel lists it. */
export interface CustomizeRow {
  readonly id: string;
  readonly title: string;
  readonly kind: UiItemKind;
  /** Placed here but hidden (`hidden = true`): listed, with Show. */
  readonly hidden: boolean;
  /** `ui.toml` sets it, or the area's whole list: no button changes it. */
  readonly locked: boolean;
  /** For an unplaced row: the bar or sidebar area it is shown in now, which Add moves it out of. */
  readonly elsewhere: UiAreaId | null;
}

/** One area as the panel draws it. */
interface CustomizeArea {
  readonly area: UiAreaId;
  /** `ui.toml` sets this area's whole list. */
  readonly pinned: boolean;
  /** What is in it, in order. */
  readonly rows: readonly CustomizeRow[];
  /** What it could take and does not hold: Add puts one here. Empty for a menu. */
  readonly unplaced: readonly CustomizeRow[];
}

/** A menu only hides and shows its entries in this panel; its submenus are View > Customize Menus'. */
export function isMenuArea(area: UiAreaId): boolean {
  return area.startsWith('menu.');
}

/** The kinds an area takes. */
function areaTakes(area: UiAreaId): readonly UiItemKind[] {
  return UI_AREA_TAKES[area];
}

/** How an item is named: its title, its action's, or its id. */
function itemTitle(id: string, item: UiItem): string {
  if (item.title) return item.title;
  const action = item.action ?? id;
  return isCoreActionId(action) ? actionDef(action).title : id;
}

/**
 * Whether `area` can take the item: its kind fits, and a built-in only goes
 * where tmuxy can draw it (`core.status.*` in the status line, and so on).
 * The phone's sheet takes only what it can draw, and the phone's own items
 * stay on the phone.
 */
function fits(area: UiAreaId, id: string, item: UiItem): boolean {
  if (!areaTakes(area).includes(item.kind)) return false;
  if (area === 'phone.bottom') return phoneViewKind(id, item) !== null;
  if (id.startsWith('core.phone.')) return area.startsWith('phone.');
  if (item.kind !== 'builtin' || isMenuArea(area)) return true;
  const family = area.slice(0, area.indexOf('.'));
  return id.startsWith(`core.${family}.`);
}

function row(layout: UiLayout, area: UiAreaId, id: string, item: UiItem): CustomizeRow {
  return {
    id,
    title: itemTitle(id, item),
    kind: item.kind,
    hidden: item.hidden === true,
    locked: isUiAreaPinned(layout, area) || isUiItemPinned(layout, id),
    elsewhere: null,
  };
}

/** The panel's bar and sidebar area that shows `id` now, other than `area`. */
function shownElsewhere(layout: UiLayout, area: UiAreaId, id: string): UiAreaId | null {
  for (const other of PANEL_AREAS) {
    if (other === area || isMenuArea(other)) continue;
    if ((layout.areas[other] ?? []).includes(id)) return other;
  }
  return null;
}

/** `area` as the panel draws it, from the layout in force. */
export function customizeArea(layout: UiLayout, area: UiAreaId): CustomizeArea {
  const rows: CustomizeRow[] = [];
  const seen = new Set<string>();
  for (const id of layout.areas[area] ?? []) {
    const item = uiItem(layout, id);
    if (!item || seen.has(id) || item.kind === 'separator') continue;
    seen.add(id);
    rows.push(row(layout, area, id, item));
  }
  const unplaced: CustomizeRow[] = [];
  if (!isMenuArea(area)) {
    for (const [id, item] of Object.entries(layout.items)) {
      if (seen.has(id) || !fits(area, id, item)) continue;
      const elsewhere = shownElsewhere(layout, area, id);
      unplaced.push({ ...row(layout, area, id, item), hidden: false, elsewhere });
    }
    unplaced.sort((a, b) => a.title.localeCompare(b.title));
  }
  return { area, pinned: isUiAreaPinned(layout, area), rows, unplaced };
}

/** The other areas an item placed in `area` can move to. */
export function moveTargets(layout: UiLayout, area: UiAreaId, id: string): readonly UiAreaId[] {
  const item = uiItem(layout, id);
  if (!item || isMenuArea(area)) return [];
  return PANEL_AREAS.filter(
    (other) =>
      other !== area &&
      !isMenuArea(other) &&
      !isUiAreaPinned(layout, other) &&
      fits(other, id, item),
  );
}

/** Hide an item: out of this bar, or out of every menu it is in (it stays listed there, with Show). */
export function hideEdit(area: UiAreaId, id: string): UiLayoutEdit {
  return isMenuArea(area) ? { op: 'hide', id } : { op: 'hide', id, area };
}

/** Show a hidden item, or add an unplaced one, in this area. */
export function showEdit(area: UiAreaId, id: string): UiLayoutEdit {
  return isMenuArea(area) ? { op: 'unhide', id } : { op: 'unhide', id, area };
}

/**
 * Move the row at `index` one place up (`-1`) or down (`1`) among the shown
 * rows, or null at an end. A hidden row is skipped: it holds no place.
 */
export function stepEdit(
  area: UiAreaId,
  rows: readonly CustomizeRow[],
  index: number,
  step: -1 | 1,
): UiLayoutEdit | null {
  const current = rows[index];
  if (!current || current.hidden) return null;
  for (let i = index + step; i >= 0 && i < rows.length; i += step) {
    const neighbour = rows[i];
    if (!neighbour || neighbour.hidden) continue;
    return step < 0
      ? { op: 'move', id: current.id, area, before: neighbour.id }
      : { op: 'move', id: current.id, area, after: neighbour.id };
  }
  return null;
}

/** Add an unplaced row here: moved out of where it is shown, else shown here. */
export function addEdit(area: UiAreaId, unplaced: CustomizeRow): UiLayoutEdit {
  return unplaced.elsewhere ? moveEdit(area, unplaced.id) : showEdit(area, unplaced.id);
}

/** Move an item into `target`, last; it leaves every other area. */
export function moveEdit(target: UiAreaId, id: string): UiLayoutEdit {
  return { op: 'move', id, area: target };
}

/** Forget what the app changed in one area, or everywhere. */
export function resetEdit(area?: UiAreaId): UiLayoutEdit {
  return area ? { op: 'reset', area } : { op: 'reset' };
}
