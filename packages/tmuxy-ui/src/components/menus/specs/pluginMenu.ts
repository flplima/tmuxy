/**
 * The Plugins items: each installed plugin's actions for a menu
 * (`[[actions]] menu = "app" | "pane" | "selection"` in its manifest),
 * labelled with the action's title and, when more than one plugin offers
 * items, grouped under each plugin's name.
 */

import type { PaneId } from '../../../domain/ids';
import type { AppMachineContext } from '../../../machines/types/context';
import { pluginKeyHint } from '../../../domain/keyLabels';
import {
  pluginItemId,
  pluginMenuEntries,
  ruleHolds,
  type PluginActionInfo,
  type PluginInfo,
  type PluginMenu,
} from '../../../domain/plugins';
import { pluginActionId } from '../../../domain/actions/registry';
import { event, local, type AppMenuNode, type AppMenuSpec } from './actions';

/** The tab an action on `paneId` (`null`: the active pane) is about. */
function tabOf(ctx: AppMachineContext | null, paneId: PaneId | null) {
  const windowId = ctx?.panes.find((p) => p.tmuxId === paneId)?.windowId ?? ctx?.activeWindowId;
  return ctx?.windows.find((w) => w.id === windowId);
}

/**
 * One plugin action as a menu item, a checkbox when its manifest says what
 * checks it. On the selection menu it is `local`
 * (the menu sends the text with the action itself); elsewhere it sends
 * PLUGIN_ACTION on `paneId` (`null`: the active pane).
 */
export function pluginItem(
  plugin: string,
  action: PluginActionInfo,
  menu: PluginMenu,
  paneId: PaneId | null,
  ctx: AppMachineContext | null,
): Extract<AppMenuNode, { kind: 'item' | 'checkbox' }> {
  const tab = tabOf(ctx, paneId);
  const node = {
    id: pluginItemId(plugin, action.id),
    actionId: pluginActionId(plugin, action.id),
    label: action.title,
    keyHint: pluginKeyHint(ctx?.keybindings ?? null, plugin, action.id),
    data: { 'plugin-action': `${plugin}:${action.id}` },
    action:
      menu === 'selection'
        ? local({ verb: 'plugin-selection', plugin, action: action.id })
        : event({ type: 'PLUGIN_ACTION', plugin, action: action.id, paneId }),
    ...(ruleHolds(plugin, action.disabled, tab) && { disabled: true }),
  };
  return action.checked
    ? { kind: 'checkbox', ...node, checked: ruleHolds(plugin, action.checked, tab) }
    : { kind: 'item', ...node };
}

/**
 * The items for `menu`, but those an item of the layout places elsewhere
 * (`skip`, by `<plugin>.<id>`): the Plugins block is the home of the
 * plugin actions nobody placed.
 */
export function pluginItems(
  plugins: ReadonlyArray<PluginInfo>,
  menu: PluginMenu,
  paneId: PaneId | null,
  ctx: AppMachineContext | null = null,
  skip: ReadonlySet<string> = new Set(),
): AppMenuSpec {
  const entries = pluginMenuEntries(plugins, menu).filter(
    ({ plugin, action }) => !skip.has(pluginActionId(plugin, action.id)),
  );
  const several = new Set(entries.map((e) => e.plugin)).size > 1;
  const nodes: AppMenuNode[] = [];
  let last: string | null = null;
  for (const { plugin, action } of entries) {
    if (several && plugin !== last) nodes.push({ kind: 'header', label: plugin });
    last = plugin;
    nodes.push(pluginItem(plugin, action, menu, paneId, ctx));
  }
  return nodes;
}

/** The Plugins submenu of the app or pane menu; nothing when it would be empty. */
export function pluginsSubmenu(
  plugins: ReadonlyArray<PluginInfo>,
  menu: 'app' | 'pane',
  paneId: PaneId | null,
  ctx: AppMachineContext | null = null,
  skip: ReadonlySet<string> = new Set(),
): AppMenuNode | null {
  const children = pluginItems(plugins, menu, paneId, ctx, skip);
  if (children.length === 0) return null;
  return { kind: 'submenu', id: `${menu}-plugins`, label: 'Plugins', children };
}
