/**
 * What a menu is drawn for (docs/CUSTOMIZATION.md, "Areas"): the layout it
 * reads, the menu area, the pane or tab it is about, and what the surface
 * showing it can do. Every entry of the layout is drawn from a scope; the
 * entries tmuxy ships (`entries/`) read the same one.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import type { PaneId, WindowId } from '../../../domain/ids';
import type { PluginInfo } from '../../../domain/plugins';
import type { MenuEnv } from '../../../domain/menus/spec';
import { evaluateWhen } from '../../../domain/actions/when';
import { actionContext, type Platform } from '../../../machines/selectors/actionContext';
import { EMPTY_UI_LAYOUT, type UiItem, type UiLayout } from '../../../domain/ui/layout';
import defaults from '../../../domain/ui/defaultLayout.gen.json';
import type { AppMenuNode, AppMenuSpec } from './actions';

/** The menu areas. */
export type MenuArea = 'menu.app' | 'menu.pane' | 'menu.tab' | 'menu.selection';

const MENU_AREAS: readonly MenuArea[] = ['menu.app', 'menu.pane', 'menu.tab', 'menu.selection'];

/** `ui.defaults.toml` alone, resolved (generated): the menus before a host has sent a layout. */
export const DEFAULT_UI_LAYOUT = defaults as unknown as UiLayout;

export interface PaneMenuOptions {
  /** The pane the menu is about; null for the app menu, which acts on the active one. */
  paneId: PaneId | null;
  /** The pane's widget's own items, shown as a section above the generic ones. */
  widgetItems?: AppMenuSpec;
  /**
   * Next / Previous Pane and the adjacent swaps. The app menu offers them; a
   * context menu is about the pane it was opened on, so it leaves them out.
   */
  navigation?: boolean;
  /** Offer "Rename Pane" (the surface showing the title owns the field). */
  rename?: boolean;
  /** "Revive Agent Session", when revive's own check says it can (`useReviveItems`). */
  reviveItems?: AppMenuSpec;
}

export interface TabMenuOptions {
  /** The tab the menu is about; null for the app menu, which acts on the active one. */
  windowId: WindowId | null;
  /** Next / Previous / Last Tab: the app menu's, not a context menu's. */
  navigation?: boolean;
}

export interface MenuScope {
  /** The app's state; null where a surface draws without it (the selection menu). */
  readonly ctx: AppMachineContext | null;
  readonly env: MenuEnv;
  readonly layout: UiLayout;
  readonly area: MenuArea;
  readonly plugins: ReadonlyArray<PluginInfo>;
  readonly pane: PaneMenuOptions;
  readonly tab: TabMenuOptions;
  /** The desktop's Window submenu, built by the surface from what it fetched. */
  readonly windowMenu?: AppMenuNode;
  /** The plugin actions an item places somewhere: the Plugins block leaves them out. */
  readonly placed: ReadonlySet<string>;
}

/** What an entry draws: a node, a block of them, or nothing here. */
export type EntryResult = AppMenuNode | readonly AppMenuNode[] | null | false | undefined;

/** How tmuxy draws one of its own items. */
export type MenuEntry = (scope: MenuScope, item: UiItem) => EntryResult;

/** An entry that needs the app's state: nothing where the surface has none. */
export function withCtx(
  build: (ctx: AppMachineContext, scope: MenuScope, item: UiItem) => EntryResult,
): MenuEntry {
  return (scope, item) => (scope.ctx ? build(scope.ctx, scope, item) : null);
}

/**
 * The layout the menus read: the host's, or before it has sent one (and on
 * a host that has none) the shipped defaults.
 */
export function menuLayout(layout: UiLayout | undefined): UiLayout {
  if (!layout || layout === EMPTY_UI_LAYOUT || Object.keys(layout.items).length === 0) {
    return DEFAULT_UI_LAYOUT;
  }
  return layout;
}

/** The ids of a menu area; an empty one is drawn as the defaults have it. */
export function menuAreaIds(layout: UiLayout, area: MenuArea): readonly string[] {
  const ids = layout.areas[area] ?? [];
  return ids.length > 0 ? ids : (DEFAULT_UI_LAYOUT.areas[area] ?? []);
}

/** An item of the layout, or of the defaults when the layout lacks it. */
export function menuItem(layout: UiLayout, id: string): UiItem | null {
  const has = (l: UiLayout) => Object.prototype.hasOwnProperty.call(l.items, id);
  if (has(layout)) return layout.items[id] ?? null;
  return has(DEFAULT_UI_LAYOUT) ? (DEFAULT_UI_LAYOUT.items[id] ?? null) : null;
}

/** The action an item runs: its `action`, or for an action item that names none, its own id. */
export function itemAction(id: string, item: UiItem): string | null {
  if (item.action) return item.action;
  return item.kind === 'action' ? id : null;
}

/** Every plugin action (`<plugin>.<id>`) an item in a menu runs. */
function placedPluginActions(layout: UiLayout): ReadonlySet<string> {
  const placed = new Set<string>();
  const seen = new Set<string>();
  const visit = (ids: readonly string[]) => {
    for (const id of ids) {
      const item = menuItem(layout, id);
      if (!item || item.hidden || seen.has(id)) continue;
      seen.add(id);
      const action = itemAction(id, item);
      if (action && !action.startsWith('core.')) placed.add(action);
      visit(item.items ?? []);
    }
  };
  for (const area of MENU_AREAS) visit(menuAreaIds(layout, area));
  return placed;
}

function platformOf(env: MenuEnv): Platform {
  if (env.isMac) return 'macos';
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return agent.includes('Windows') ? 'windows' : 'linux';
}

/** Whether `when` holds for the pane or tab the menu is about. */
export function whenHolds(scope: MenuScope, when: string | undefined): boolean {
  if (!when) return true;
  const selection = scope.area === 'menu.selection';
  const platform = platformOf(scope.env);
  const context = scope.ctx
    ? actionContext(
        scope.ctx,
        { isTauri: scope.env.isTauri, platform },
        { paneId: scope.pane.paneId, windowId: scope.tab.windowId },
        selection ? { selection } : {},
      )
    : { platform, selection: String(selection) };
  return evaluateWhen(when, context, (error) => console.warn(`ui.toml: ${error}`));
}

/** A scope for `area`, from what a surface knows. */
export function menuScope(
  ctx: AppMachineContext | null,
  env: MenuEnv,
  area: MenuArea,
  options: {
    plugins?: ReadonlyArray<PluginInfo>;
    pane?: PaneMenuOptions;
    tab?: TabMenuOptions;
    windowMenu?: AppMenuNode;
  } = {},
): MenuScope {
  const layout = menuLayout(ctx?.uiLayout);
  return {
    ctx,
    env,
    layout,
    area,
    plugins: options.plugins ?? ctx?.plugins ?? [],
    pane: options.pane ?? { paneId: null },
    tab: options.tab ?? { windowId: null },
    windowMenu: options.windowMenu,
    placed: placedPluginActions(layout),
  };
}
