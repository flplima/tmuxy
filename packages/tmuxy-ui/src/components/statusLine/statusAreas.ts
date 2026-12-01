/**
 * The status line's three areas (docs/CUSTOMIZATION.md, "Areas"): which
 * items each one draws, in order, for the app's state now. The built-in
 * parts are `core.status.*` items `ui.defaults.toml` places; `ui.toml` and
 * the state layer hide, move and add to them like any other item.
 */

import type { AppMachineContext } from '../../machines/types/context';
import type { MenuEnv } from '../../domain/menus/spec';
import { evaluateWhen } from '../../domain/actions/when';
import { actionContext } from '../../machines/selectors/actionContext';
import { uiAreaItems, type UiAreaEntry, type UiLayout } from '../../domain/ui/layout';
import { layoutOrDefaults } from '../../domain/ui/defaultLayout';
import { platformOf } from '../menus/specs/menuScope';

export const STATUS_AREAS = ['status.left', 'status.center', 'status.right'] as const;
export type StatusArea = (typeof STATUS_AREAS)[number];

export type StatusEntries = Readonly<Record<StatusArea, readonly UiAreaEntry[]>>;

/** Every item of each area, before `when`: what the layout places there. */
export function statusAreaEntries(layout: UiLayout | undefined): StatusEntries {
  const resolved = layoutOrDefaults(layout);
  return {
    'status.left': uiAreaItems(resolved, 'status.left'),
    'status.center': uiAreaItems(resolved, 'status.center'),
    'status.right': uiAreaItems(resolved, 'status.right'),
  };
}

/** Whether the line is drawn at all: an area holds an item. With none the terminal gets the row. */
export function isStatusLineShown(layout: UiLayout | undefined): boolean {
  const entries = statusAreaEntries(layout);
  return STATUS_AREAS.some((area) => entries[area].length > 0);
}

/**
 * The ids each area draws now, `when` applied for the active pane, as one
 * string: a selector's answer that only changes when what is drawn does.
 */
export function shownStatusIds(ctx: AppMachineContext, env: MenuEnv): string {
  const entries = statusAreaEntries(ctx.uiLayout);
  const anyWhen = STATUS_AREAS.some((area) => entries[area].some((e) => e.item.when));
  const context = anyWhen
    ? actionContext(ctx, { isTauri: env.isTauri, platform: platformOf(env) })
    : null;
  return STATUS_AREAS.map((area) =>
    entries[area]
      .filter(
        ({ item }) =>
          !item.when ||
          (context !== null &&
            evaluateWhen(item.when, context, (error) => console.warn(`ui.toml: ${error}`))),
      )
      .map(({ id }) => id)
      .join(','),
  ).join('|');
}

/** The entries `shownStatusIds` names, out of `entries`. */
export function pickShown(entries: StatusEntries, shown: string): StatusEntries {
  const [left = '', center = '', right = ''] = shown.split('|');
  const keep = (area: StatusArea, ids: string) => {
    const wanted = new Set(ids.split(',').filter(Boolean));
    return entries[area].filter(({ id }) => wanted.has(id));
  };
  return {
    'status.left': keep('status.left', left),
    'status.center': keep('status.center', center),
    'status.right': keep('status.right', right),
  };
}
