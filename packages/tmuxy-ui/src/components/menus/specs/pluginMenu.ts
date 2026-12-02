/**
 * The Plugins items: each installed plugin's actions for a menu
 * (`[[actions]] menu = "app" | "pane" | "selection"` in its manifest),
 * labelled with the action's title and, when more than one plugin offers
 * items, grouped under each plugin's name.
 */

import type { PaneId } from '../../../domain/ids';
import type { KeyBindings } from '../../../domain/wire';
import { pluginKeyHint } from '../../../domain/keyLabels';
import {
  pluginItemId,
  pluginMenuEntries,
  type PluginInfo,
  type PluginMenu,
} from '../../../domain/plugins';
import { pluginActionId } from '../../../domain/actions/registry';
import { event, local, type AppMenuNode, type AppMenuSpec } from './actions';

/**
 * One plugin action as a menu item. On the selection menu it is `local`
 * (the menu sends the text with the action itself); elsewhere it sends
 * PLUGIN_ACTION on `paneId` (`null`: the active pane).
 */
export function pluginItem(
  plugin: string,
  action: { readonly id: string; readonly title: string },
  menu: PluginMenu,
  paneId: PaneId | null,
  keybindings: KeyBindings | null,
): Extract<AppMenuNode, { kind: 'item' }> {
  return {
    kind: 'item',
    id: pluginItemId(plugin, action.id),
    actionId: pluginActionId(plugin, action.id),
    label: action.title,
    keyHint: pluginKeyHint(keybindings, plugin, action.id),
    data: { 'plugin-action': `${plugin}:${action.id}` },
    action:
      menu === 'selection'
        ? local({ verb: 'plugin-selection', plugin, action: action.id })
        : event({ type: 'PLUGIN_ACTION', plugin, action: action.id, paneId }),
  };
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
  keybindings: KeyBindings | null = null,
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
    nodes.push(pluginItem(plugin, action, menu, paneId, keybindings));
  }
  return nodes;
}

/** The Plugins submenu of the app or pane menu; nothing when it would be empty. */
export function pluginsSubmenu(
  plugins: ReadonlyArray<PluginInfo>,
  menu: 'app' | 'pane',
  paneId: PaneId | null,
  keybindings: KeyBindings | null = null,
  skip: ReadonlySet<string> = new Set(),
): AppMenuNode | null {
  const children = pluginItems(plugins, menu, paneId, keybindings, skip);
  if (children.length === 0) return null;
  return { kind: 'submenu', id: `${menu}-plugins`, label: 'Plugins', children };
}
