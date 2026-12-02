/**
 * The entries a bar draws for a scope now: what the layout places in its
 * areas, `when` applied for the pane or tab it is drawn for.
 */

import { useMemo } from 'react';
import { useAppSelector } from '../../machines/appHooks';
import type { UiAreaId } from '../../domain/ui/layout';
import { useMenuEnv } from '../menus/menuEnv';
import { areaEntries, pickShownEntries, shownAreaIds, type AreaEntries } from './areas';
import type { ItemScope } from './BarItem';

export function useBarAreas<A extends UiAreaId>(
  areas: readonly A[],
  scope: ItemScope = {},
): AreaEntries<A> {
  const env = useMenuEnv();
  const layout = useAppSelector((ctx) => ctx.uiLayout);
  const { paneId, windowId } = scope;
  const shown = useAppSelector((ctx) => shownAreaIds(ctx, env, areas, { paneId, windowId }));
  return useMemo(
    () => pickShownEntries(areas, areaEntries(layout, areas), shown),
    [areas, layout, shown],
  );
}
