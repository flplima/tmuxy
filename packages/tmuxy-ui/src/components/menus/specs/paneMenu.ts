/**
 * The pane menu (`menu.pane`): the hamburger's Pane submenu, the native Pane
 * menu, a pane header's right-click and icon menu, and the sidebar tree's
 * pane rows. One list, from the layout (`layoutMenu.ts`), with the parts a
 * surface leaves out named by the options; the entries are `entries/pane.ts`.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import type { MenuEnv } from '../../../domain/menus/spec';
import { isMacPlatform, isTauri } from '../../../infra/platform';
import { areaMenu } from './layoutMenu';
import { menuScope, type PaneMenuOptions } from './menuScope';
import type { AppMenuSpec } from './actions';

/** What a menu surface is, when the caller has not said. */
export function hostEnv(): MenuEnv {
  return { isDemo: false, isTauri: isTauri(), isMac: isMacPlatform() };
}

export function paneMenuSpec(
  ctx: AppMachineContext,
  options: PaneMenuOptions,
  env: MenuEnv = hostEnv(),
): AppMenuSpec {
  return areaMenu(menuScope(ctx, env, 'menu.pane', { pane: options }));
}
