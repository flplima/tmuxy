/**
 * The application menu: the hamburger on the web and on Linux, the menu bar
 * on macOS. One spec; `placeAppItems` puts the app's own items where each
 * host's convention says.
 */

import type { AppMachineContext } from '../../../machines/types/context';
import type { TraceLevel, ThemeInfo, ThemeMode } from '../../../domain/wireSettings';
import { PINNABLE, pinnedLabel } from '../../../domain/pins';
import type { MenuIconName } from '../../../domain/menus/icons';
import { separator, tidy, type MenuEnv } from '../../../domain/menus/spec';
import { paneMenuSpec } from './paneMenu';
import { tabMenuSpec } from './tabMenu';
import { pluginsSubmenu } from './pluginMenu';
import { profilesSubmenu } from './profilesMenu';
import { actionRun } from '../../../machines/actionRuns';
import { CORE_ACTIONS } from '../../../domain/actions/registry';
import {
  actionCheckbox,
  actionItem,
  event,
  type AppMenuAction,
  type AppMenuNode,
  type AppMenuSpec,
} from './actions';

export interface AppMenuOptions {
  /** The active pane's widget items, for the Pane submenu. */
  widgetItems?: AppMenuSpec;
  /** The desktop's Window submenu, built by the surface from what it fetched. */
  windowMenu?: AppMenuNode;
}

const LAYOUTS: ReadonlyArray<{ layout: string; label: string; icon: MenuIconName }> = [
  { layout: 'even-horizontal', label: 'Even Horizontal', icon: 'layout-even-horizontal' },
  { layout: 'even-vertical', label: 'Even Vertical', icon: 'layout-even-vertical' },
  { layout: 'main-horizontal', label: 'Main Horizontal', icon: 'layout-main-horizontal' },
  { layout: 'main-vertical', label: 'Main Vertical', icon: 'layout-main-vertical' },
  { layout: 'tiled', label: 'Tiled', icon: 'layout-tiled' },
];

/** The items that open the palette; the palette leaves them out of its own list. */
export const PALETTE_ITEM_IDS = {
  all: CORE_ACTIONS['core.palette.open'].menu,
  goTo: CORE_ACTIONS['core.palette.go-to'].menu,
} as const;

const MODES: ReadonlyArray<{ mode: ThemeMode; label: string }> = [
  { mode: 'dark', label: 'Dark Mode' },
  { mode: 'light', label: 'Light Mode' },
  { mode: 'auto', label: 'System' },
];

function themeHasMode(
  themes: ReadonlyArray<ThemeInfo>,
  name: string,
  mode: 'dark' | 'light',
): boolean {
  // A theme the list does not name (yet) is taken to support both modes.
  const modes = themes.find((t) => t.name === name)?.modes;
  return modes === undefined || modes.includes(mode);
}

export function themeMenuSpec(ctx: AppMachineContext): AppMenuSpec {
  const { themeName, themeMode, availableThemes, pinnedOptions } = ctx;
  const has = (mode: 'dark' | 'light') => themeHasMode(availableThemes, themeName, mode);
  // An option tmuxy.conf sets is the config's: every item for it is greyed
  // out, and the one in effect says where it is set.
  const modePinned = pinnedOptions.includes(PINNABLE.themeMode);
  const themePinned = pinnedOptions.includes(PINNABLE.theme);
  return tidy([
    // A mode the current theme declares no palette for is greyed out: picking
    // it would draw the page in the browser's defaults.
    ...MODES.map(
      ({ mode, label }): AppMenuNode =>
        actionCheckbox(null, 'core.theme.mode', themeMode === mode, {
          id: `theme-mode-${mode}`,
          label: pinnedLabel(label, modePinned && themeMode === mode),
          args: { mode },
          disabled: modePinned || (mode === 'auto' ? !has('dark') || !has('light') : !has(mode)),
        }),
    ),
    separator,
    ...availableThemes.map(
      (t): AppMenuNode =>
        actionCheckbox(null, 'core.theme.set', themeName === t.name, {
          id: `theme-set-${t.name}`,
          label: pinnedLabel(t.displayName, themePinned && themeName === t.name),
          args: { name: t.name },
          disabled: themePinned,
        }),
    ),
  ]);
}

export function viewMenuSpec(ctx: AppMachineContext, env: MenuEnv): AppMenuSpec {
  const { keybindings } = ctx;
  const pinned = (option: string) => ctx.pinnedOptions.includes(option);
  return tidy([
    // Both search what the menus hold (components/palette): the first lists
    // everything, the second only the sessions, tabs and panes to go to.
    actionItem(keybindings, 'core.palette.open', { isMac: env.isMac }),
    actionItem(keybindings, 'core.palette.go-to'),
    separator,
    { kind: 'submenu', id: 'menu-theme', label: 'Theme', children: themeMenuSpec(ctx) },
    // The demo's backend keeps no profiles.
    !env.isDemo && profilesSubmenu(ctx.profiles),
    separator,
    actionItem(keybindings, 'core.activity.toggle'),
    actionItem(keybindings, 'core.activity.most-urgent'),
    separator,
    ...LAYOUTS.map(
      (l): AppMenuNode =>
        actionItem(keybindings, 'core.layout.select', {
          id: `view-layout-${l.layout}`,
          label: l.label,
          icon: l.icon,
          args: { layout: l.layout },
        }),
    ),
    separator,
    actionItem(keybindings, 'core.font.bigger'),
    actionItem(keybindings, 'core.font.smaller'),
    actionItem(keybindings, 'core.font.reset'),
    separator,
    // One switch for the machine, remembered in tmuxy.state.json — not a
    // per-client preference like the theme — unless tmuxy.conf pins it.
    actionCheckbox(keybindings, 'core.cursor-blink.toggle', ctx.cursorBlink, {
      label: pinnedLabel('Blinking Cursor', pinned(PINNABLE.cursorBlink)),
      disabled: pinned(PINNABLE.cursorBlink),
    }),
    actionCheckbox(keybindings, 'core.send-ask.toggle', ctx.sendAsk, {
      label: pinnedLabel('Ask Before Sending Keys', pinned(PINNABLE.sendAsk)),
      disabled: pinned(PINNABLE.sendAsk),
    }),
    // This device's push notifications (infra/pushNotifications.ts): off for
    // every device with `@tmuxy-notify off`, and the demo has no server to push from.
    !env.isDemo &&
      ctx.pushState !== 'unsupported' &&
      actionCheckbox(
        keybindings,
        'core.notify.toggle',
        ctx.notifyAllowed && ctx.pushState === 'on',
        {
          label: !ctx.notifyAllowed
            ? 'Notify When a Pane Needs You (off in tmuxy.conf)'
            : ctx.pushState === 'denied'
              ? 'Notify When a Pane Needs You (blocked by the browser)'
              : 'Notify When a Pane Needs You',
          disabled: !ctx.notifyAllowed || ctx.pushState === 'denied' || ctx.pushState === 'working',
        },
      ),
    // The native blur only exists on macOS, and only the desktop app has a
    // window to make see-through.
    env.isTauri &&
      env.isMac &&
      actionCheckbox(keybindings, 'core.transparency.toggle', ctx.transparency, {
        label: pinnedLabel('Enable Window Transparency', pinned(PINNABLE.transparency)),
        disabled: pinned(PINNABLE.transparency),
      }),
  ]);
}

/**
 * Debug — the local action trace and nothing else (docs/TRACING.md). The
 * settings are read when the submenu opens rather than held: the backend is
 * the authority (a DO_NOT_TRACK kill switch can refuse an enable).
 */
export function debugMenuSpec(ctx: AppMachineContext, env: MenuEnv): AppMenuSpec {
  const trace = ctx.traceSettings;
  const levels: ReadonlyArray<{ value: TraceLevel; label: string }> = [
    { value: 'shape', label: 'Shape' },
    { value: 'labeled', label: 'Labeled' },
    { value: 'full', label: 'Full' },
  ];
  return tidy([
    actionCheckbox(null, 'core.trace.toggle', trace?.enabled ?? false, {
      args: { enabled: !(trace?.enabled ?? false) },
      disabled: trace?.locked ?? false,
    }),
    separator,
    { kind: 'header', label: 'Trace Level' },
    {
      kind: 'radio-group',
      id: 'trace-level',
      actionId: 'core.trace.level',
      value: trace?.level ?? 'shape',
      options: levels.map((l) => ({
        value: l.value,
        label: l.label,
        disabled: !trace?.enabled,
        action: actionRun('core.trace.level', {}, { level: l.value }),
      })),
    },
    separator,
    // The trace file lives on the machine running the backend, so only the
    // desktop app can open it — a browser tab cannot.
    env.isTauri && actionItem(null, 'core.trace.open', { disabled: !trace?.enabled }),
    actionItem(null, 'core.trace.copy', { disabled: !trace?.path }),
    actionItem(null, 'core.trace.copy-path', { disabled: !trace?.enabled || !trace?.path }),
    actionItem(null, 'core.debug.copy-report'),
    actionItem(null, 'core.debug.copy-state'),
  ]);
}

/**
 * The app's own items — the ones about the app rather than about a pane,
 * tab or session. On macOS they are the `tmuxy` menu, in HIG order with the
 * predefined items around them; elsewhere they are the hamburger's last
 * section (Linux keeps Restart and Quit; a browser tab has neither).
 */
export function appItemsSpec(env: MenuEnv, placement: 'native-bar' | 'hamburger'): AppMenuSpec {
  const own: AppMenuNode[] = tidy<AppMenuAction>([
    !env.isDemo && actionItem(null, 'core.config.reload'),
    env.isTauri && actionItem(null, 'core.app.restart'),
  ]);
  if (placement === 'native-bar') {
    return tidy([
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
  return tidy([...own, env.isTauri && !env.isMac && actionItem(null, 'core.app.quit')]);
}

export function sessionMenuSpec(ctx: AppMachineContext, env: MenuEnv): AppMenuSpec {
  const { keybindings } = ctx;
  const demo = { disabled: env.isDemo };
  return tidy([
    actionItem(keybindings, 'core.session.new', demo),
    actionItem(keybindings, 'core.session.rename', demo),
    // Only the desktop detaches; the web server answers `unavailable`.
    actionItem(keybindings, 'core.session.detach', { disabled: env.isDemo || !env.isTauri }),
    actionItem(keybindings, 'core.session.kill', demo),
  ]);
}

/** The whole app menu, as the hamburger shows it; the menu bar takes its submenus. */
export function appMenuSpec(
  ctx: AppMachineContext,
  env: MenuEnv,
  options: AppMenuOptions = {},
): AppMenuSpec {
  return tidy<AppMenuAction>([
    {
      kind: 'submenu',
      id: 'menu-pane',
      label: 'Pane',
      children: paneMenuSpec(ctx, { paneId: null, widgetItems: options.widgetItems }),
    },
    {
      kind: 'submenu',
      id: 'menu-tab',
      label: 'Tab',
      children: tabMenuSpec(ctx, { windowId: null }),
    },
    {
      kind: 'submenu',
      id: 'menu-session',
      label: 'Session',
      children: sessionMenuSpec(ctx, env),
    },
    options.windowMenu,
    { kind: 'submenu', id: 'menu-view', label: 'View', children: viewMenuSpec(ctx, env) },
    pluginsSubmenu(ctx.plugins, 'app', null, ctx.keybindings),
    // The trace is a developer's tool for their own machine; the demo's
    // visitors have nothing to trace it into.
    !env.isDemo && {
      kind: 'submenu',
      id: 'menu-debug',
      label: 'Debug',
      onOpen: event({ type: 'FETCH_TRACE_SETTINGS' }),
      children: debugMenuSpec(ctx, env),
    },
    separator,
    ...appItemsSpec(env, 'hamburger'),
  ]);
}
