/**
 * The status line's three areas (docs/CUSTOMIZATION.md, "Areas"), read
 * through the bars' shared module (`components/bars/areas.ts`). The
 * built-in parts are `core.status.*` items `ui.defaults.toml` places.
 */

import type { AppMachineContext } from '../../machines/types/context';
import type { MenuEnv } from '../../domain/menus/spec';
import type { UiLayout } from '../../domain/ui/layout';
import { areaEntries, pickShownEntries, shownAreaIds, type AreaEntries } from '../bars/areas';

export const STATUS_AREAS = ['status.left', 'status.center', 'status.right'] as const;
export type StatusArea = (typeof STATUS_AREAS)[number];

export type StatusEntries = AreaEntries<StatusArea>;

/** Every item of each area, before `when`: what the layout places there. */
export function statusAreaEntries(layout: UiLayout | undefined): StatusEntries {
  return areaEntries(layout, STATUS_AREAS);
}

/** Whether the line is drawn at all: an area holds an item. With none the terminal gets the row. */
export function isStatusLineShown(layout: UiLayout | undefined): boolean {
  const entries = statusAreaEntries(layout);
  return STATUS_AREAS.some((area) => entries[area].length > 0);
}

/** The ids each area draws now, `when` applied for the active pane. */
export function shownStatusIds(ctx: AppMachineContext, env: MenuEnv): string {
  return shownAreaIds(ctx, env, STATUS_AREAS);
}

/** The entries `shownStatusIds` names, out of `entries`. */
export function pickShown(entries: StatusEntries, shown: string): StatusEntries {
  return pickShownEntries(STATUS_AREAS, entries, shown);
}
