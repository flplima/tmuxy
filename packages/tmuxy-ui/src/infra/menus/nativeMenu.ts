/**
 * The desktop's native renderer for a menu spec (`domain/menus/spec.ts`):
 * a popup at a point for every context menu, and on macOS the application
 * menu bar — both built with `@tauri-apps/api/menu`, so the item callbacks
 * run here in the page and dispatch through the same `MenuDispatch` the
 * in-app menu uses. muda backs it with NSMenu on macOS and GTK on Linux.
 *
 * Every call can fail (no Tauri, a compositor without GTK menus, a refused
 * capability); the caller then draws the in-app menu in the same gesture.
 */

import type { MenuDispatch, MenuNode, MenuSpec, PredefinedItem } from '../../domain/menus/spec';
import type {
  CheckMenuItem,
  IconMenuItem,
  Menu,
  MenuItem,
  PredefinedMenuItem,
  Submenu,
} from '@tauri-apps/api/menu';
import { nativeMenuIcon } from './nativeIcons';
import { appShortcutAccelerator } from '../../domain/appShortcuts';
import { isMacPlatform } from '../platform';
import { Generation } from '../generation';

type MenuApi = typeof import('@tauri-apps/api/menu');
type NativeItem = CheckMenuItem | IconMenuItem | MenuItem | PredefinedMenuItem | Submenu;

/** The item's own accelerator, else its action's app shortcut on this platform. */
function acceleratorOf(node: { accelerator?: string; actionId?: string }): string | undefined {
  if (node.accelerator) return node.accelerator;
  return node.actionId ? appShortcutAccelerator(node.actionId, isMacPlatform()) : undefined;
}

const PREDEFINED: Record<
  PredefinedItem,
  | 'Copy'
  | 'Paste'
  | 'Hide'
  | 'HideOthers'
  | 'ShowAll'
  | 'Quit'
  | 'Minimize'
  | 'Maximize'
  | { About: null }
> = {
  about: { About: null },
  hide: 'Hide',
  'hide-others': 'HideOthers',
  'show-all': 'ShowAll',
  quit: 'Quit',
  copy: 'Copy',
  paste: 'Paste',
  minimize: 'Minimize',
  maximize: 'Maximize',
};

async function buildItems<A>(
  api: MenuApi,
  spec: MenuSpec<A>,
  dispatch: MenuDispatch<A>,
): Promise<NativeItem[]> {
  const items: NativeItem[] = [];
  const run = (action: A) => () => dispatch(action);
  for (const node of spec) {
    items.push(await buildItem(api, node, run, dispatch));
  }
  return items;
}

async function buildItem<A>(
  api: MenuApi,
  node: MenuNode<A>,
  run: (action: A) => () => void,
  dispatch: MenuDispatch<A>,
): Promise<NativeItem> {
  switch (node.kind) {
    case 'separator':
      return api.PredefinedMenuItem.new({ item: 'Separator' });
    case 'predefined':
      return api.PredefinedMenuItem.new({ item: PREDEFINED[node.which] });
    case 'header':
      return api.MenuItem.new({ text: node.label, enabled: false });
    case 'item': {
      const options = {
        id: node.id,
        text: node.label,
        enabled: !node.disabled,
        accelerator: acceleratorOf(node),
        action: run(node.action),
      };
      const icon = node.icon ? await nativeMenuIcon(node.icon) : null;
      return icon ? api.IconMenuItem.new({ ...options, icon }) : api.MenuItem.new(options);
    }
    case 'checkbox':
      return api.CheckMenuItem.new({
        id: node.id,
        text: node.label,
        checked: node.checked,
        enabled: !node.disabled,
        accelerator: acceleratorOf(node),
        action: run(node.action),
      });
    // No native radio group: one check item per option, the chosen one ticked.
    case 'radio-group':
      return api.Submenu.new({
        id: node.id,
        text: '',
        items: await Promise.all(
          node.options.map((option) =>
            api.CheckMenuItem.new({
              id: `${node.id}:${option.value}`,
              text: option.label,
              checked: option.value === node.value,
              enabled: !option.disabled,
              action: run(option.action),
            }),
          ),
        ),
      });
    case 'submenu':
      return api.Submenu.new({
        id: node.id,
        text: node.label,
        enabled: !node.disabled,
        items: await buildItems(api, node.children, dispatch),
      });
  }
}

/**
 * A radio group is a flat run of check items in a native menu, not a
 * submenu: lift each group's options into the list that holds it.
 */
function flattenRadioGroups<A>(spec: MenuSpec<A>): MenuSpec<A> {
  return spec.flatMap((node): MenuNode<A>[] => {
    if (node.kind === 'radio-group') {
      return node.options.map((option) => ({
        kind: 'checkbox',
        id: `${node.id}:${option.value}`,
        label: option.label,
        checked: option.value === node.value,
        disabled: option.disabled,
        action: option.action,
      }));
    }
    if (node.kind === 'submenu') return [{ ...node, children: flattenRadioGroups(node.children) }];
    return [node];
  });
}

/**
 * Show the spec as a native popup at a page point. Resolves once the popup
 * has been shown — on macOS once it has closed again — and rejects where no
 * native popup is to be had, for the caller to fall back.
 */
export async function popupNativeMenu<A>(
  spec: MenuSpec<A>,
  dispatch: MenuDispatch<A>,
  at: { x: number; y: number },
): Promise<void> {
  const api = await import('@tauri-apps/api/menu');
  const { LogicalPosition } = await import('@tauri-apps/api/dpi');
  const menu = await api.Menu.new({
    items: await buildItems(api, flattenRadioGroups(spec), dispatch),
  });
  try {
    await menu.popup(new LogicalPosition(at.x, at.y));
  } finally {
    // The items' callbacks have fired by now on macOS; elsewhere the menu
    // keeps them until it is closed.
    void menu.close().catch(() => {});
  }
}

let appMenu: Menu | null = null;
/** Counts the calls to `setNativeAppMenu`; only the latest may take the bar. */
const appMenuBuilds = new Generation();

/**
 * Make the spec the application's menu bar (macOS). The previous one is
 * released once the new one is in place, so the bar never blinks empty. A
 * call overtaken by a newer one while building its items throws the menu
 * away: the newer spec is the current one, and a slower, older build must
 * not replace it.
 */
export async function setNativeAppMenu<A>(
  spec: MenuSpec<A>,
  dispatch: MenuDispatch<A>,
): Promise<void> {
  const build = appMenuBuilds.next();
  const api = await import('@tauri-apps/api/menu');
  const menu = await api.Menu.new({
    items: await buildItems(api, flattenRadioGroups(spec), dispatch),
  });
  if (!appMenuBuilds.isCurrent(build)) {
    void menu.close().catch(() => {});
    return;
  }
  await menu.setAsAppMenu();
  const previous = appMenu;
  appMenu = menu;
  if (previous) void previous.close().catch(() => {});
}
