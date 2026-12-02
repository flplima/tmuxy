/**
 * The tab menu (`menu.tab`): the hamburger's and the native Tab menu (about
 * the active tab, with navigation), and a tab's own context menu (about that
 * tab). From the layout (`layoutMenu.ts`); the entries are `entries/tab.ts`.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import type { MenuEnv } from '../../../domain/menus/spec';
import { areaMenu } from './layoutMenu';
import { menuScope, type TabMenuOptions } from './menuScope';
import { hostEnv } from './paneMenu';
import type { AppMenuSpec } from './actions';

export function tabMenuSpec(
  ctx: AppMachineContext,
  options: TabMenuOptions,
  env: MenuEnv = hostEnv(),
): AppMenuSpec {
  return areaMenu(menuScope(ctx, env, 'menu.tab', { tab: options }));
}
