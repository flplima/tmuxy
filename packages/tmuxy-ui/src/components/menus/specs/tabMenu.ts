/**
 * The tab menus: the hamburger's and the native Tab menu (about the active
 * tab, with navigation), and a tab's own context menu (about that tab).
 */

import type { AppMachineContext } from '../../../machines/types/context';
import { stripTabs } from '../../../domain/windows';
import type { WindowId } from '../../../domain/ids';
import type { CoreActionId } from '../../../domain/actions/registry';
import { separator, tidy } from '../../../domain/menus/spec';
import { actionCheckbox, actionItem, type AppMenuNode, type AppMenuSpec } from './actions';

export interface TabMenuOptions {
  /** The tab the menu is about; null for the app menu, which acts on the active one. */
  windowId: WindowId | null;
  /** Next / Previous / Last Tab: the app menu's, not a context menu's. */
  navigation?: boolean;
}

export function tabMenuSpec(ctx: AppMachineContext, options: TabMenuOptions): AppMenuSpec {
  const { keybindings } = ctx;
  const tabs = stripTabs(ctx.windows);
  const single = tabs.length <= 1;
  const windowId = options.windowId ?? ctx.activeWindowId;
  const target = ctx.windows.find((w) => w.id === windowId);
  const navigation = options.navigation ?? true;
  // A context menu names its tab; the app menu's items act on the active one.
  const about = { windowId: options.windowId };

  const nav = (id: CoreActionId): AppMenuNode => actionItem(keybindings, id, { disabled: single });

  return tidy([
    actionItem(keybindings, 'core.tab.new'),
    actionItem(keybindings, 'core.overview.toggle'),
    navigation && separator,
    navigation && nav('core.tab.next'),
    navigation && nav('core.tab.previous'),
    navigation && nav('core.tab.last'),
    separator,
    // A window option, so a checkbox: on, only the row holding the active
    // pane stays expanded (docs/TMUX.md).
    actionCheckbox(keybindings, 'core.tab.stack-toggle', Boolean(target?.collapsible), {
      target: { windowId },
    }),
    actionItem(keybindings, 'core.tab.rename', { target: about }),
    separator,
    actionItem(keybindings, 'core.tab.close', { target: about }),
  ]);
}
