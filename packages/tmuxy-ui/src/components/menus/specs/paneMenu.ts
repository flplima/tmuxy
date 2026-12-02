/**
 * The pane menu: the hamburger's Pane submenu, the native Pane menu, a
 * pane header's right-click and icon menu, and the sidebar tree's pane rows —
 * one list, with the parts a surface leaves out named by the options.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import { markedPaneId, paneTakesCopyMode } from '../../../domain/client';
import type { PaneId } from '../../../domain/ids';
import type { CoreActionId } from '../../../domain/actions/registry';
import { pluginsSubmenu } from './pluginMenu';
import { separator, tidy } from '../../../domain/menus/spec';
import { actionItem, type AppMenuNode, type AppMenuSpec } from './actions';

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

export function paneMenuSpec(ctx: AppMachineContext, options: PaneMenuOptions): AppMenuSpec {
  const { keybindings } = ctx;
  const paneId = options.paneId ?? ctx.activePaneId;
  const marked = markedPaneId(ctx.panes);
  const isMarked = marked !== null && marked === paneId;
  const hasMarked = marked !== null;
  const single = ctx.panes.filter((p) => p.windowId === ctx.activeWindowId).length <= 1;
  const navigation = options.navigation ?? true;

  const widget = options.widgetItems ?? [];
  const revive = options.reviveItems ?? [];

  // Ops run on the focused pane (a context menu focuses its pane first), so
  // they name none; the rest name the pane the menu is about.
  const op = (id: CoreActionId, disabled = false): AppMenuNode =>
    actionItem(keybindings, id, { disabled });
  const forPane = (id: CoreActionId, disabled = false): AppMenuNode =>
    actionItem(keybindings, id, { target: { paneId: options.paneId }, disabled });
  const noShellPrompts = !paneId || !paneTakesCopyMode(ctx.panes, paneId);

  return tidy([
    ...revive,
    revive.length > 0 && separator,
    ...widget,
    widget.length > 0 && separator,
    options.rename && forPane('core.pane.rename'),
    options.rename && separator,
    op('core.pane.split-below'),
    op('core.pane.split-right'),
    separator,
    navigation && op('core.pane.next', single),
    navigation && op('core.pane.previous', single),
    navigation && separator,
    navigation && op('core.pane.swap-previous', single),
    navigation && op('core.pane.swap-next', single),
    navigation && separator,
    isMarked ? op('core.pane.unmark') : op('core.pane.mark'),
    op('core.pane.swap-marked', !hasMarked || isMarked),
    op('core.pane.join-marked', !hasMarked || isMarked),
    separator,
    op('core.pane.move-to-new-tab'),
    op('core.pane.group-add'),
    separator,
    op('core.pane.copy-mode', noShellPrompts),
    op('core.pane.paste'),
    op('core.pane.clear'),
    separator,
    // The shell's prompts (OSC 133): the jump between them and the copy of
    // the newest command's output. Greyed out for a full-screen application,
    // which has no scrollback of the shell's behind it.
    forPane('core.pane.prompt-previous', noShellPrompts),
    forPane('core.pane.prompt-next', noShellPrompts),
    forPane('core.pane.copy-last-output', noShellPrompts),
    separator,
    pluginsSubmenu(ctx.plugins, 'pane', paneId, keybindings),
    separator,
    op('core.pane.zoom'),
    separator,
    // The group-aware close names the pane, or none for the one the keyboard
    // is in; picking it first would switch to a hidden group window.
    forPane('core.pane.close'),
  ]);
}
