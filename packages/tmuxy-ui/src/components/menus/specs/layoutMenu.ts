/**
 * The menus as areas (docs/CUSTOMIZATION.md): each of `menu.app`,
 * `menu.pane`, `menu.tab` and `menu.selection` is an ordered list of item
 * ids, and so is each submenu's `items`. An item tmuxy ships draws as its
 * entry says (`entries/`); any other names an action, a submenu or a
 * separator, and draws from that. `title` renames an entry, `when` gates it,
 * `hidden` (or an area's `hide`) leaves it out.
 */

import type { PaneId } from '../../../domain/ids';
import { separator, tidy } from '../../../domain/menus/spec';
import { isIcon } from '../../../domain/menus/icons';
import { actionDef, isCoreActionId, type ActionTarget } from '../../../domain/actions/registry';
import { appShortcutMenuHint } from '../../../domain/appShortcuts';
import type { PluginMenu } from '../../../domain/plugins';
import { argsOf, type UiItem } from '../../../domain/ui/layout';
import {
  event,
  actionItem,
  type AppMenuAction,
  type AppMenuNode,
  type AppMenuSpec,
} from './actions';
import { pluginItem } from './pluginMenu';
import { PANE_ENTRIES } from './entries/pane';
import { TAB_ENTRIES } from './entries/tab';
import { APP_ENTRIES } from './entries/app';
import { CUSTOMIZE_ENTRIES } from './entries/customize';
import {
  itemAction,
  menuAreaIds,
  menuItem,
  whenHolds,
  type EntryResult,
  type MenuArea,
  type MenuEntry,
  type MenuScope,
} from './menuScope';

const ENTRIES: Readonly<Record<string, MenuEntry>> = {
  ...PANE_ENTRIES,
  ...TAB_ENTRIES,
  ...APP_ENTRIES,
  ...CUSTOMIZE_ENTRIES,
};

/** tmuxy's submenus: the id tests and the native menu bar know each by, and what it reads on open. */
const SUBMENUS: Readonly<Record<string, { id: string; shown?: (scope: MenuScope) => boolean }>> = {
  'core.menu.session': { id: 'menu-session' },
  'core.menu.view': { id: 'menu-view' },
  'core.menu.theme': { id: 'menu-theme' },
  // The trace is a developer's tool for their own machine; the demo's
  // visitors have nothing to trace it into.
  'core.menu.debug': { id: 'menu-debug', shown: (scope) => !scope.env.isDemo },
};

const OPENERS: Readonly<Record<string, AppMenuAction>> = {
  'core.menu.debug': event({ type: 'FETCH_TRACE_SETTINGS' }),
};

/** The app menu's submenus that show another area's list: one change reaches both. */
const AREA_SUBMENUS: Readonly<Record<string, { area: MenuArea; id: string }>> = {
  'core.menu.pane': { area: 'menu.pane', id: 'menu-pane' },
  'core.menu.tab': { area: 'menu.tab', id: 'menu-tab' },
};

const PLUGIN_MENUS: Readonly<Record<MenuArea, PluginMenu>> = {
  'menu.app': 'app',
  'menu.pane': 'pane',
  'menu.tab': 'pane',
  'menu.selection': 'selection',
};

/** The pane or tab an action item acts on in this menu. */
function targetOf(scope: MenuScope): ActionTarget {
  if (scope.area === 'menu.pane') return { paneId: scope.pane.paneId };
  if (scope.area === 'menu.tab') return { windowId: scope.tab.windowId };
  return {};
}

/** The pane a plugin's action gets: in a tab's own menu, that tab's active one. */
function pluginPane(scope: MenuScope): PaneId | null {
  if (scope.area !== 'menu.tab') return scope.pane.paneId;
  const tab = scope.ctx?.windows.find((w) => w.id === scope.tab.windowId);
  return tab?.activePaneId ?? null;
}

/** An `action` item tmuxy draws no entry of its own for: from its action, title, icon and args. */
function actionEntry(scope: MenuScope, id: string, item: UiItem): AppMenuNode | null {
  const action = itemAction(id, item);
  if (!action) return null;
  const keybindings = scope.ctx?.keybindings ?? null;
  if (isCoreActionId(action)) {
    const args = argsOf(item);
    const pattern = actionDef(action).menu;
    // A core item keeps the menu id its action is known by (`view-layout-tiled`).
    const family = pattern?.endsWith('*') ? Object.values(args)[0] : undefined;
    const nodeId = !id.startsWith('core.')
      ? id
      : family !== undefined
        ? `${pattern?.slice(0, -1)}${String(family)}`
        : (pattern ?? id);
    return actionItem(keybindings, action, {
      id: nodeId,
      target: targetOf(scope),
      args,
      ...(item.title ? { label: item.title } : {}),
      ...(isIcon(item.icon) ? { icon: item.icon } : {}),
    });
  }
  const dot = action.indexOf('.');
  const plugin = scope.plugins.find((p) => p.name === action.slice(0, dot));
  const found = plugin?.actions.find((a) => a.id === action.slice(dot + 1));
  if (!plugin || !found) return null;
  const node = pluginItem(
    plugin.name,
    found,
    PLUGIN_MENUS[scope.area],
    pluginPane(scope),
    scope.ctx,
  );
  return { ...node, id: id.startsWith('user.') ? id : node.id, label: item.title ?? node.label };
}

function submenuEntry(scope: MenuScope, id: string, item: UiItem): AppMenuNode | null {
  const area = AREA_SUBMENUS[id];
  if (area) {
    const children = layoutMenu(
      { ...scope, area: area.area },
      menuAreaIds(scope.layout, area.area),
    );
    if (children.length === 0) return null;
    return { kind: 'submenu', id: area.id, label: item.title ?? id, children };
  }
  const meta = SUBMENUS[id];
  if (meta?.shown && !meta.shown(scope)) return null;
  const children = layoutMenu(scope, item.items ?? []);
  if (children.length === 0) return null;
  const onOpen = OPENERS[id];
  return {
    kind: 'submenu',
    id: meta?.id ?? id,
    label: item.title ?? id,
    ...(onOpen ? { onOpen } : {}),
    children,
  };
}

/** The node, marked with the item it is drawn for, and named by `title` when one is given. */
function stamped(node: AppMenuNode, id: string, title?: string): AppMenuNode {
  if (node.kind !== 'item' && node.kind !== 'checkbox' && node.kind !== 'submenu') return node;
  return { ...node, itemId: id, ...(title ? { label: title } : {}) };
}

/** What an entry tmuxy draws made: a block as it is, one node named as the user says. */
function retitled(made: EntryResult, item: UiItem, id: string): readonly AppMenuNode[] {
  if (!made) return [];
  if (Array.isArray(made)) return made as readonly AppMenuNode[];
  return [stamped(made as AppMenuNode, id, item.title)];
}

function entry(scope: MenuScope, id: string, item: UiItem): readonly AppMenuNode[] {
  if (item.kind === 'separator') return [separator];
  const own = ENTRIES[id];
  if (own && (item.kind === 'builtin' || !item.action || item.action === id)) {
    return retitled(own(scope, item), item, id);
  }
  if (item.kind === 'submenu' || AREA_SUBMENUS[id]) {
    const node = submenuEntry(scope, id, item);
    return node ? [stamped(node, id)] : [];
  }
  if (item.kind !== 'action') return [];
  const node = actionEntry(scope, id, item);
  return node ? [stamped(node, id)] : [];
}

/** The entries `ids` name, in order: each id once, hidden and gated ones left out. */
function layoutMenu(scope: MenuScope, ids: readonly string[]): AppMenuSpec {
  const nodes: AppMenuNode[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const item = menuItem(scope.layout, id);
    if (!item || item.hidden || seen.has(id) || !whenHolds(scope, item.when)) continue;
    seen.add(id);
    nodes.push(...entry(scope, id, item));
  }
  return tidy(nodes);
}

/** Each item named by its app shortcut where that key runs it, else by the key it was built with. */
function withShortcutHints(scope: MenuScope, spec: AppMenuSpec): AppMenuSpec {
  const rootKeys = new Set(scope.ctx?.keybindings?.root_bindings.map((b) => b.key));
  const hinted = (nodes: AppMenuSpec): AppMenuSpec =>
    nodes.map((node) => {
      if (node.kind === 'submenu') return { ...node, children: hinted(node.children) };
      if ((node.kind !== 'item' && node.kind !== 'checkbox') || !node.actionId) return node;
      const keyHint = appShortcutMenuHint(node.actionId, scope.env, rootKeys);
      return keyHint ? { ...node, keyHint } : node;
    });
  return hinted(spec);
}

/** A menu area's entries. */
export function areaMenu(scope: MenuScope): AppMenuSpec {
  return withShortcutHints(scope, layoutMenu(scope, menuAreaIds(scope.layout, scope.area)));
}

/** A submenu's entries, by its item id (`core.menu.view`). */
export function submenuItems(scope: MenuScope, id: string): AppMenuSpec {
  return withShortcutHints(scope, layoutMenu(scope, menuItem(scope.layout, id)?.items ?? []));
}
