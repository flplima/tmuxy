/**
 * The application menu (`menu.app`): the hamburger on the web and on Linux,
 * the menu bar on macOS. One spec, from the layout (`layoutMenu.ts`);
 * `appItemsSpec` puts the app's own items where each host's convention says.
 * The entries are `entries/app.ts`.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import { separator, tidy, type MenuEnv } from '../../../domain/menus/spec';
import { CORE_ACTIONS } from '../../../domain/actions/registry';
import { areaMenu, submenuItems } from './layoutMenu';
import { menuScope } from './menuScope';
import type { AppMenuAction, AppMenuNode, AppMenuSpec } from './actions';

export interface AppMenuOptions {
  /** The active pane's widget items, for the Pane submenu. */
  widgetItems?: AppMenuSpec;
  /** The desktop's Window submenu, built by the surface from what it fetched. */
  windowMenu?: AppMenuNode;
}

/** The items that open the palette; the palette leaves them out of its own list. */
export const PALETTE_ITEM_IDS = {
  all: CORE_ACTIONS['core.palette.open'].menu,
  goTo: CORE_ACTIONS['core.palette.go-to'].menu,
} as const;

type SubmenuNode = Extract<AppMenuNode, { kind: 'submenu' }>;

const WEB: MenuEnv = { isDemo: false, isTauri: false, isMac: false };

const appScope = (ctx: AppMachineContext | null, env: MenuEnv, options: AppMenuOptions = {}) =>
  menuScope(ctx, env, 'menu.app', {
    pane: { paneId: null, widgetItems: options.widgetItems },
    windowMenu: options.windowMenu,
  });

export function themeMenuSpec(ctx: AppMachineContext, env: MenuEnv = WEB): AppMenuSpec {
  return submenuItems(appScope(ctx, env), 'core.menu.theme');
}

export function viewMenuSpec(ctx: AppMachineContext, env: MenuEnv): AppMenuSpec {
  return submenuItems(appScope(ctx, env), 'core.menu.view');
}

/** Debug: the local action trace and nothing else (docs/TRACING.md). */
export function debugMenuSpec(ctx: AppMachineContext, env: MenuEnv): AppMenuSpec {
  return submenuItems(appScope(ctx, env), 'core.menu.debug');
}

/** The app menu's entries that are not submenus: the app's own items. */
function ownItems(spec: AppMenuSpec): AppMenuSpec {
  return spec.filter((node) => node.kind === 'item' || node.kind === 'checkbox');
}

/**
 * The app's own items: the ones about the app rather than about a pane,
 * tab or session (`own`, the app menu's entries that are not submenus). On
 * macOS they are the `tmuxy` menu, in HIG order with the predefined items
 * around them; elsewhere they are the hamburger's last section.
 */
export function appItemsSpec(
  env: MenuEnv,
  placement: 'native-bar' | 'hamburger',
  own: AppMenuSpec = ownItems(areaMenu(appScope(null, env))),
): AppMenuSpec {
  if (placement === 'hamburger') return own;
  return tidy<AppMenuAction>([
    { kind: 'predefined', which: 'about' },
    separator,
    ...own,
    separator,
    { kind: 'predefined', which: 'hide' },
    { kind: 'predefined', which: 'hide-others' },
    { kind: 'predefined', which: 'show-all' },
    separator,
    { kind: 'predefined', which: 'quit' },
  ]);
}

/** The whole app menu, as the hamburger shows it; the menu bar takes its submenus. */
export function appMenuSpec(
  ctx: AppMachineContext,
  env: MenuEnv,
  options: AppMenuOptions = {},
): AppMenuSpec {
  return areaMenu(appScope(ctx, env, options));
}

/** The app menu, split as the macOS menu bar lays it out: its submenus, and the app's own items. */
export function appMenuParts(
  ctx: AppMachineContext,
  env: MenuEnv,
  options: AppMenuOptions = {},
): { submenus: SubmenuNode[]; own: AppMenuSpec } {
  const spec = appMenuSpec(ctx, env, options);
  const submenus = spec.filter((node): node is SubmenuNode => node.kind === 'submenu');
  return { submenus, own: ownItems(spec) };
}
