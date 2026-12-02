/**
 * The phone's two areas (docs/CUSTOMIZATION.md): `phone.bottom`, the views
 * of the bottom sheet, and `phone.keys`, the key row under the terminal.
 * `ui.defaults.toml` places tmuxy's own (`core.phone.*`) as the phone has
 * always drawn them; `ui.toml` and the state layer hide, reorder and add.
 *
 * The sheet draws its three built-ins, the tree as a panel, and `list`
 * panels. A `pane` or `page` panel needs a pane of its own, which the sheet
 * has not: it is left out here and refused by `tmuxy config check`.
 */

import { isIcon, type MenuIconName } from '../menus/icons';
import type { ActionArgs } from '../actions/registry';
import { layoutOrDefaults } from './defaultLayout';
import { argsOf, uiAreaItems, type UiItem, type UiLayout } from './layout';
import { panelOf, TREE_PANEL, type SidebarPanel } from './panels';

/** The bottom sheet's built-in views, by item id. */
export const PHONE_MENU_VIEW = 'core.phone.menu';
export const PHONE_TREE_VIEW = 'core.phone.tree';
export const PHONE_DOCK_VIEW = 'core.phone.dock';

/** What a view of the sheet draws. */
export type PhoneViewKind = 'menu' | 'tree' | 'dock' | 'list';

const BUILTIN_VIEWS: Readonly<Record<string, PhoneViewKind>> = {
  [PHONE_MENU_VIEW]: 'menu',
  [PHONE_TREE_VIEW]: 'tree',
  [PHONE_DOCK_VIEW]: 'dock',
};

/** One view of the bottom sheet. */
export interface PhoneView {
  readonly id: string;
  readonly kind: PhoneViewKind;
  readonly title: string;
  readonly icon?: MenuIconName;
  /** For a `list`: the panel whose rows it draws. */
  readonly panel?: SidebarPanel;
}

/** What `item` draws in the sheet, or null for one it cannot. */
export function phoneViewKind(id: string, item: UiItem): PhoneViewKind | null {
  if (item.kind === 'builtin') return BUILTIN_VIEWS[id] ?? null;
  if (item.kind !== 'panel') return null;
  const view = item.view ?? (item.page ? 'page' : 'pane');
  if (view === 'list') return item.exec?.length ? 'list' : null;
  if (view === 'builtin') return id === TREE_PANEL ? 'tree' : null;
  return null;
}

const viewsCache = new WeakMap<UiLayout, readonly PhoneView[]>();

/** The sheet's views, in order: the layout's, or before a host has sent one the defaults'. */
export function phoneBottomViews(layout: UiLayout | undefined): readonly PhoneView[] {
  const resolved = layoutOrDefaults(layout);
  const hit = viewsCache.get(resolved);
  if (hit) return hit;
  const views = uiAreaItems(resolved, 'phone.bottom').flatMap(({ id, item }): PhoneView[] => {
    const kind = phoneViewKind(id, item);
    if (!kind) return [];
    const panel = kind === 'list' ? panelOf(id, item) : null;
    return [
      {
        id,
        kind,
        title: item.title ?? id,
        ...(isIcon(item.icon) ? { icon: item.icon } : {}),
        ...(panel ? { panel } : {}),
      },
    ];
  });
  viewsCache.set(resolved, views);
  return views;
}

/** The view in front: the one picked when the sheet still has it, else the first. */
export function shownPhoneView(views: readonly PhoneView[], picked: string): PhoneView | null {
  return views.find((v) => v.id === picked) ?? views[0] ?? null;
}

/** One key of the key row: an `action` item. */
export interface PhoneKey {
  readonly id: string;
  /** What the key shows; its `data-key-row` too. */
  readonly label: string;
  readonly icon?: MenuIconName;
  readonly action: string;
  readonly args: ActionArgs;
}

const keysCache = new WeakMap<UiLayout, readonly PhoneKey[]>();

/**
 * The key row's keys, in order. An item with neither a title nor an icon
 * has nothing to show and is left out. Empty: the row is not drawn.
 */
export function phoneKeys(layout: UiLayout | undefined): readonly PhoneKey[] {
  const resolved = layoutOrDefaults(layout);
  const hit = keysCache.get(resolved);
  if (hit) return hit;
  const keys = uiAreaItems(resolved, 'phone.keys').flatMap(({ id, item }): PhoneKey[] => {
    if (item.kind !== 'action') return [];
    const icon = isIcon(item.icon) ? item.icon : undefined;
    if (!item.title && !icon) return [];
    return [
      {
        id,
        label: item.title ?? id,
        ...(icon ? { icon } : {}),
        action: item.action ?? id,
        args: argsOf(item),
      },
    ];
  });
  keysCache.set(resolved, keys);
  return keys;
}
