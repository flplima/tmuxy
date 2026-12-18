/**
 * The tab menu's own entries (`menu.tab`): the app menu's are about the
 * active tab and add Next/Previous/Last; a tab's context menu is about that
 * tab.
 */

import { stripTabs } from '../../../../domain/windows';
import { canFold } from '../../../../domain/stackFold';
import type { CoreActionId } from '../../../../domain/actions/registry';
import { actionCheckbox, actionItem } from '../actions';
import { withCtx, type MenuEntry, type MenuScope } from '../menuScope';

const plain = (id: CoreActionId): MenuEntry => withCtx((ctx) => actionItem(ctx.keybindings, id));

// A context menu names its tab; the app menu's items act on the active one.
const about = (id: CoreActionId): MenuEntry =>
  withCtx((ctx, scope) =>
    actionItem(ctx.keybindings, id, { target: { windowId: scope.tab.windowId } }),
  );

const nav = (id: CoreActionId): MenuEntry =>
  withCtx(
    (ctx, scope: MenuScope) =>
      (scope.tab.navigation ?? true) &&
      actionItem(ctx.keybindings, id, { disabled: stripTabs(ctx.windows).length <= 1 }),
  );

export const TAB_ENTRIES: Readonly<Record<string, MenuEntry>> = {
  'core.tab.new': plain('core.tab.new'),
  'core.overview.toggle': plain('core.overview.toggle'),
  'core.tab.next': nav('core.tab.next'),
  'core.tab.previous': nav('core.tab.previous'),
  'core.tab.last': nav('core.tab.last'),
  // A window option, so a checkbox: on, only the row holding the active
  // pane stays expanded (docs/TMUX.md). A tab of several panes side by side
  // at its top split has no rows to fold, so it cannot be stacked; one pane
  // can, and its later splits fold. A stacked tab can always be turned back.
  'core.tab.stack-toggle': withCtx((ctx, scope) => {
    const windowId = scope.tab.windowId ?? ctx.activeWindowId;
    const target = ctx.windows.find((w) => w.id === windowId);
    const stacked = Boolean(target?.collapsible);
    const tree = target?.paneTree ?? null;
    const split = tree !== null && typeof tree !== 'string';
    return actionCheckbox(ctx.keybindings, 'core.tab.stack-toggle', stacked, {
      target: { windowId },
      disabled: !stacked && split && !canFold(tree),
    });
  }),
  'core.tab.rename': about('core.tab.rename'),
  'core.tab.close': about('core.tab.close'),
};
