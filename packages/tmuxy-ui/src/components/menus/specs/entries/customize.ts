/**
 * View > Customize Menus: hide any entry of the four menus, and forget what
 * was hidden. Picking an entry under "Hide" writes the layout's state layer
 * through the same edit as `tmuxy ui hide` (docs/CUSTOMIZATION.md); an
 * entry the user's `ui.toml` sets is greyed out and says so, since tmuxy
 * never writes that file.
 */

import { actionDef, isCoreActionId } from '../../../../domain/actions/registry';
import { isUiItemPinned, type UiItem, type UiLayout } from '../../../../domain/ui/layout';
import { uiPinnedLabel } from '../../../../domain/pins';
import { actionRun } from '../../../../machines/actionRuns';
import { separator, tidy } from '../../../../domain/menus/spec';
import { actionItem, type AppMenuNode, type AppMenuSpec } from '../actions';
import {
  itemAction,
  menuAreaIds,
  menuItem,
  type MenuArea,
  type MenuEntry,
  type MenuScope,
} from '../menuScope';

/** The Hide tree: the palette leaves it out, or it would list every entry twice. */
export const HIDE_SUBMENU_ID = 'menu-customize-hide';

const AREA_TITLES: ReadonlyArray<{ area: MenuArea; title: string }> = [
  { area: 'menu.app', title: 'App Menu' },
  { area: 'menu.pane', title: 'Pane Menu' },
  { area: 'menu.tab', title: 'Tab Menu' },
  { area: 'menu.selection', title: 'Selection Menu' },
];

/** How an entry is named in the Hide tree: its title, its action's, or its id. */
function entryTitle(scope: MenuScope, id: string, item: UiItem): string {
  if (item.title) return item.title;
  const action = itemAction(id, item);
  if (action && isCoreActionId(action)) return actionDef(action).title;
  for (const plugin of scope.plugins) {
    const found = plugin.actions.find((a) => `${plugin.name}.${a.id}` === action);
    if (found) return found.title;
  }
  return id;
}

function hideItem(layout: UiLayout, id: string, label: string): AppMenuNode {
  const pinned = isUiItemPinned(layout, id);
  return {
    kind: 'item',
    id: `hide-${id}`,
    actionId: 'core.menus.hide',
    label: uiPinnedLabel(label, pinned),
    disabled: pinned,
    action: actionRun('core.menus.hide', {}, { id }),
  };
}

function hideEntries(scope: MenuScope, ids: readonly string[], seen: Set<string>): AppMenuSpec {
  const nodes: AppMenuNode[] = [];
  for (const id of ids) {
    const item = menuItem(scope.layout, id);
    if (!item || item.hidden || item.kind === 'separator' || seen.has(id)) continue;
    seen.add(id);
    const label = entryTitle(scope, id, item);
    if (item.kind !== 'submenu') {
      nodes.push(hideItem(scope.layout, id, label));
      continue;
    }
    nodes.push({
      kind: 'submenu',
      id: `hide-menu-${id}`,
      label,
      children: tidy([
        hideItem(scope.layout, id, `The Whole “${label}” Submenu`),
        separator,
        ...hideEntries(scope, item.items ?? [], seen),
      ]),
    });
  }
  return nodes;
}

export const CUSTOMIZE_ENTRIES: Readonly<Record<string, MenuEntry>> = {
  // The demo's backend keeps no layout to change.
  'core.menu.customize': (scope, item) =>
    !scope.env.isDemo && {
      kind: 'submenu',
      id: 'menu-customize',
      label: item.title ?? 'Customize Menus',
      children: [
        {
          kind: 'submenu',
          id: HIDE_SUBMENU_ID,
          label: 'Hide',
          children: AREA_TITLES.map(
            ({ area, title }): AppMenuNode => ({
              kind: 'submenu',
              id: `hide-area-${area}`,
              label: title,
              children: hideEntries(scope, menuAreaIds(scope.layout, area), new Set()),
            }),
          ),
        },
        separator,
        actionItem(null, 'core.menus.reset'),
      ],
    },
};
