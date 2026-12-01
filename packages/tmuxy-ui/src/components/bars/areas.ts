/**
 * A bar's areas (docs/CUSTOMIZATION.md, "Areas"): which items each one
 * draws, in order, for a scope now. The status line, the top bar, a tab, a
 * pane header and an overview card all read their areas through here; each
 * one's built-in parts are `core.*` items `ui.defaults.toml` places, and
 * `ui.toml` and the state layer hide, move and add to them like any other.
 */

import type { AppMachineContext } from '../../machines/types/context';
import type { MenuEnv } from '../../domain/menus/spec';
import type { ActionTarget } from '../../domain/actions/registry';
import { evaluateWhen } from '../../domain/actions/when';
import { actionContext } from '../../machines/selectors/actionContext';
import {
  uiAreaItems,
  type UiAreaEntry,
  type UiAreaId,
  type UiLayout,
} from '../../domain/ui/layout';
import { layoutOrDefaults } from '../../domain/ui/defaultLayout';
import { platformOf } from '../menus/specs/menuScope';

export const TOPBAR_AREAS = ['topbar.left', 'topbar.actions', 'topbar.right'] as const;
export type TopBarArea = (typeof TOPBAR_AREAS)[number];

export const TAB_AREAS = ['tab.left', 'tab.right'] as const;
export type TabArea = (typeof TAB_AREAS)[number];

export const PANE_HEADER_AREAS = ['pane-header.left', 'pane-header.right'] as const;
export type PaneHeaderArea = (typeof PANE_HEADER_AREAS)[number];

export const OVERVIEW_AREAS = ['overview.card'] as const;

export type AreaEntries<A extends UiAreaId> = Readonly<Record<A, readonly UiAreaEntry[]>>;

/** Per layout, per list of areas, the entries already worked out: the same object while the layout is. */
const entriesCache = new WeakMap<UiLayout, Map<readonly UiAreaId[], unknown>>();

/** Every item of each of `areas`, before `when`: what the layout places there. */
export function areaEntries<A extends UiAreaId>(
  layout: UiLayout | undefined,
  areas: readonly A[],
): AreaEntries<A> {
  const resolved = layoutOrDefaults(layout);
  let cached = entriesCache.get(resolved);
  if (!cached) {
    cached = new Map();
    entriesCache.set(resolved, cached);
  }
  const hit = cached.get(areas);
  if (hit) return hit as AreaEntries<A>;
  const entries = Object.fromEntries(
    areas.map((area) => [area, uiAreaItems(resolved, area)]),
  ) as unknown as AreaEntries<A>;
  cached.set(areas, entries);
  return entries;
}

/**
 * The ids each of `areas` draws now, `when` applied for `target` (the
 * active pane when none), as one string: a selector's answer that only
 * changes when what is drawn does.
 */
export function shownAreaIds<A extends UiAreaId>(
  ctx: AppMachineContext,
  env: MenuEnv,
  areas: readonly A[],
  target: ActionTarget = {},
): string {
  const entries = areaEntries(ctx.uiLayout, areas);
  const anyWhen = areas.some((area) => entries[area].some((e) => e.item.when));
  const context = anyWhen
    ? actionContext(ctx, { isTauri: env.isTauri, platform: platformOf(env) }, target)
    : null;
  return areas
    .map((area) =>
      entries[area]
        .filter(
          ({ item }) =>
            !item.when ||
            (context !== null &&
              evaluateWhen(item.when, context, (error) => console.warn(`ui.toml: ${error}`))),
        )
        .map(({ id }) => id)
        .join(','),
    )
    .join('|');
}

/** The entries `shownAreaIds` names, out of `entries`. */
export function pickShownEntries<A extends UiAreaId>(
  areas: readonly A[],
  entries: AreaEntries<A>,
  shown: string,
): AreaEntries<A> {
  const lists = shown.split('|');
  return Object.fromEntries(
    areas.map((area, i) => {
      const wanted = new Set((lists[i] ?? '').split(',').filter(Boolean));
      return [area, entries[area].filter(({ id }) => wanted.has(id))];
    }),
  ) as unknown as AreaEntries<A>;
}
