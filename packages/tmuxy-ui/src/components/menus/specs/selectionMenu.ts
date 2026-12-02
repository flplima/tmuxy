/**
 * The selection menu: copy the selected text, type it into the pane, or hand
 * it to a plugin's selection action (which gets it in a file).
 */

import type { PluginInfo } from '../../../domain/plugins';
import { pluginItems } from './pluginMenu';
import { separator, tidy } from '../../../domain/menus/spec';
import { actionItem, type AppMenuSpec } from './actions';

export function selectionMenuSpec(plugins: ReadonlyArray<PluginInfo> = []): AppMenuSpec {
  return tidy([
    actionItem(null, 'core.selection.copy'),
    actionItem(null, 'core.selection.send-keys'),
    separator,
    ...pluginItems(plugins, 'selection', null),
  ]);
}
