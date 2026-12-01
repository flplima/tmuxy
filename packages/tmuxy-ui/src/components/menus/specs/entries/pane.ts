/**
 * The pane menu's own entries (`menu.pane`): what each `core.*` item of the
 * list draws for the pane the menu is about. Next/Previous and the swaps act
 * on the active pane, so only the app menu, which is about the active pane,
 * draws them; Rename only where the surface owns the title's field.
 */

import type { AppMachineContext } from '../../../../machines/types/context';
import { markedPaneId, paneTakesCopyMode } from '../../../../domain/client';
import type { CoreActionId } from '../../../../domain/actions/registry';
import { pluginsSubmenu } from '../pluginMenu';
import { actionItem, type AppMenuNode } from '../actions';
import { withCtx, type MenuEntry, type MenuScope } from '../menuScope';

/** What the pane menu's entries ask of the pane it is about. */
function facts(ctx: AppMachineContext, scope: MenuScope) {
  const paneId = scope.pane.paneId ?? ctx.activePaneId;
  const marked = markedPaneId(ctx.panes);
  return {
    paneId,
    isMarked: marked !== null && marked === paneId,
    hasMarked: marked !== null,
    single: ctx.panes.filter((p) => p.windowId === ctx.activeWindowId).length <= 1,
    noShellPrompts: !paneId || !paneTakesCopyMode(ctx.panes, paneId),
  };
}

// Ops run on the focused pane (a context menu focuses its pane first), so
// they name none; the rest name the pane the menu is about.
const op = (id: CoreActionId, disabled?: (f: ReturnType<typeof facts>) => boolean): MenuEntry =>
  withCtx((ctx, scope) =>
    actionItem(ctx.keybindings, id, { disabled: disabled?.(facts(ctx, scope)) ?? false }),
  );

const forPane = (
  id: CoreActionId,
  disabled?: (f: ReturnType<typeof facts>) => boolean,
): MenuEntry =>
  withCtx((ctx, scope) =>
    actionItem(ctx.keybindings, id, {
      target: { paneId: scope.pane.paneId },
      disabled: disabled?.(facts(ctx, scope)) ?? false,
    }),
  );

const navigating =
  (entry: MenuEntry): MenuEntry =>
  (scope, item) =>
    (scope.pane.navigation ?? true) && entry(scope, item);

const single = (f: ReturnType<typeof facts>) => f.single;
const notToMarked = (f: ReturnType<typeof facts>) => !f.hasMarked || f.isMarked;
// The shell's prompts (OSC 133) and copy mode: greyed out for a full-screen
// application, which has no scrollback of the shell's behind it.
const noPrompts = (f: ReturnType<typeof facts>) => f.noShellPrompts;

export const PANE_ENTRIES: Readonly<Record<string, MenuEntry>> = {
  'core.pane.revive-items': (scope) => scope.pane.reviveItems ?? [],
  'core.pane.widget-items': (scope) => scope.pane.widgetItems ?? [],
  'core.pane.rename': (scope, item) =>
    Boolean(scope.pane.rename) && forPane('core.pane.rename')(scope, item),
  'core.pane.split-below': op('core.pane.split-below'),
  'core.pane.split-right': op('core.pane.split-right'),
  'core.pane.next': navigating(op('core.pane.next', single)),
  'core.pane.previous': navigating(op('core.pane.previous', single)),
  'core.pane.swap-previous': navigating(op('core.pane.swap-previous', single)),
  'core.pane.swap-next': navigating(op('core.pane.swap-next', single)),
  'core.pane.mark': withCtx(
    (ctx, scope): AppMenuNode =>
      actionItem(
        ctx.keybindings,
        facts(ctx, scope).isMarked ? 'core.pane.unmark' : 'core.pane.mark',
        { disabled: false },
      ),
  ),
  'core.pane.swap-marked': op('core.pane.swap-marked', notToMarked),
  'core.pane.join-marked': op('core.pane.join-marked', notToMarked),
  'core.pane.move-to-new-tab': op('core.pane.move-to-new-tab'),
  'core.pane.group-add': op('core.pane.group-add'),
  'core.pane.copy-mode': op('core.pane.copy-mode', noPrompts),
  'core.pane.paste': op('core.pane.paste'),
  'core.pane.clear': op('core.pane.clear'),
  'core.pane.prompt-previous': forPane('core.pane.prompt-previous', noPrompts),
  'core.pane.prompt-next': forPane('core.pane.prompt-next', noPrompts),
  'core.pane.copy-last-output': forPane('core.pane.copy-last-output', noPrompts),
  'core.plugins.pane': withCtx((ctx, scope) =>
    pluginsSubmenu(scope.plugins, 'pane', facts(ctx, scope).paneId, ctx.keybindings, scope.placed),
  ),
  'core.pane.zoom': op('core.pane.zoom'),
  // The group-aware close names the pane, or none for the one the keyboard
  // is in; picking it first would switch to a hidden group window.
  'core.pane.close': forPane('core.pane.close'),
};
