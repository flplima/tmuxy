/**
 * The app menu's own entries (`menu.app` and its submenus) and the
 * selection menu's: the ones whose state, platform or contents tmuxy works
 * out (a checkbox, a pinned option, the theme list, the trace level).
 */

import type { TraceLevel, ThemeInfo, ThemeMode } from '../../../../domain/wireSettings';
import { PINNABLE, pinnedLabel } from '../../../../domain/pins';
import type { CoreActionId } from '../../../../domain/actions/registry';
import { actionRun } from '../../../../machines/actionRuns';
import { profilesSubmenu } from '../profilesMenu';
import { pluginItems, pluginsSubmenu } from '../pluginMenu';
import { actionCheckbox, actionItem, type AppMenuNode } from '../actions';
import { withCtx, type MenuEntry } from '../menuScope';

const MODES: ReadonlyArray<{ mode: ThemeMode; label: string }> = [
  { mode: 'dark', label: 'Dark Mode' },
  { mode: 'light', label: 'Light Mode' },
  { mode: 'auto', label: 'Auto' },
];

const LEVELS: ReadonlyArray<{ value: TraceLevel; label: string }> = [
  { value: 'shape', label: 'Shape' },
  { value: 'labeled', label: 'Labeled' },
  { value: 'full', label: 'Full' },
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

const plain = (id: CoreActionId): MenuEntry => withCtx((ctx) => actionItem(ctx.keybindings, id));

/** A machine-wide switch: greyed out and labelled when tmuxy.conf pins it. */
const pinnable = (
  id: CoreActionId,
  label: string,
  option: string,
  on: 'cursorBlink' | 'smoothCursor' | 'optionAsMeta' | 'sendAsk' | 'transparency',
) =>
  withCtx((ctx) => {
    const pinned = ctx.pinnedOptions.includes(option);
    return actionCheckbox(ctx.keybindings, id, ctx[on], {
      label: pinnedLabel(label, pinned),
      disabled: pinned,
    });
  });

/** The demo has no server to keep these. */
const notDemo =
  (entry: MenuEntry): MenuEntry =>
  (scope, item) =>
    !scope.env.isDemo && entry(scope, item);

const SESSION: Record<string, MenuEntry> = {
  'core.session.new': withCtx((ctx, s) =>
    actionItem(ctx.keybindings, 'core.session.new', { disabled: s.env.isDemo }),
  ),
  'core.session.rename': withCtx((ctx, s) =>
    actionItem(ctx.keybindings, 'core.session.rename', { disabled: s.env.isDemo }),
  ),
  // Only the desktop detaches; the web server answers `unavailable`.
  'core.session.detach': withCtx((ctx, s) =>
    actionItem(ctx.keybindings, 'core.session.detach', {
      disabled: s.env.isDemo || !s.env.isTauri,
    }),
  ),
  'core.session.kill': withCtx((ctx, s) =>
    actionItem(ctx.keybindings, 'core.session.kill', { disabled: s.env.isDemo }),
  ),
};

const THEME: Record<string, MenuEntry> = {
  // An option tmuxy.conf sets is the config's: every item for it is greyed
  // out, and the one in effect says where it is set. A mode the current
  // theme declares no palette for is greyed out: picking it would draw the
  // page in the browser's defaults. Auto only ever resolves to a mode the
  // theme has (infra/themeManager.ts), so one palette is enough for it.
  'core.theme.modes': withCtx(({ themeName, themeMode, availableThemes, pinnedOptions }) => {
    const pinned = pinnedOptions.includes(PINNABLE.themeMode);
    const has = (mode: 'dark' | 'light') => themeHasMode(availableThemes, themeName, mode);
    return MODES.map(
      ({ mode, label }): AppMenuNode =>
        actionCheckbox(null, 'core.theme.mode', themeMode === mode, {
          id: `theme-mode-${mode}`,
          label: pinnedLabel(label, pinned && themeMode === mode),
          args: { mode },
          disabled: pinned || (mode === 'auto' ? !has('dark') && !has('light') : !has(mode)),
        }),
    );
  }),
  'core.theme.list': withCtx(({ themeName, availableThemes, pinnedOptions }) => {
    const pinned = pinnedOptions.includes(PINNABLE.theme);
    return availableThemes.map(
      (t): AppMenuNode =>
        actionCheckbox(null, 'core.theme.set', themeName === t.name, {
          id: `theme-set-${t.name}`,
          label: pinnedLabel(t.displayName, pinned && themeName === t.name),
          args: { name: t.name },
          disabled: pinned,
        }),
    );
  }),
};

const VIEW: Record<string, MenuEntry> = {
  // Both search what the menus hold (components/palette): the first lists
  // everything, the second only the sessions, tabs and panes to go to.
  'core.palette.open': withCtx((ctx, s) =>
    actionItem(ctx.keybindings, 'core.palette.open', { isMac: s.env.isMac }),
  ),
  'core.palette.go-to': plain('core.palette.go-to'),
  // The demo's backend keeps no profiles.
  'core.menu.profiles': notDemo(withCtx((ctx) => profilesSubmenu(ctx.profiles))),
  'core.activity.toggle': plain('core.activity.toggle'),
  'core.activity.most-urgent': plain('core.activity.most-urgent'),
  'core.font.bigger': plain('core.font.bigger'),
  'core.font.smaller': plain('core.font.smaller'),
  'core.font.reset': plain('core.font.reset'),
  'core.terminal-font.bigger': plain('core.terminal-font.bigger'),
  'core.terminal-font.smaller': plain('core.terminal-font.smaller'),
  // One switch for the machine, remembered in tmuxy.state.json (not a
  // per-client preference like the theme) unless tmuxy.conf pins it.
  'core.cursor-blink.toggle': pinnable(
    'core.cursor-blink.toggle',
    'Blinking Cursor',
    PINNABLE.cursorBlink,
    'cursorBlink',
  ),
  'core.smooth-cursor.toggle': pinnable(
    'core.smooth-cursor.toggle',
    'Smooth Cursor',
    PINNABLE.smoothCursor,
    'smoothCursor',
  ),
  // Option types Mac characters only on macOS; elsewhere Alt already sends Meta.
  'core.option-as-meta.toggle': (scope, item) =>
    scope.env.isMac &&
    pinnable(
      'core.option-as-meta.toggle',
      'Option as Meta',
      PINNABLE.optionAsMeta,
      'optionAsMeta',
    )(scope, item),
  'core.send-ask.toggle': pinnable(
    'core.send-ask.toggle',
    'Ask Before Sending Keys',
    PINNABLE.sendAsk,
    'sendAsk',
  ),
  // This device's push notifications (infra/pushNotifications.ts): off for
  // every device with `@tmuxy-notify off`, and the demo has no server to push from.
  'core.notify.toggle': notDemo(
    withCtx(
      (ctx) =>
        ctx.pushState !== 'unsupported' &&
        actionCheckbox(
          ctx.keybindings,
          'core.notify.toggle',
          ctx.notifyAllowed && ctx.pushState === 'on',
          {
            label: !ctx.notifyAllowed
              ? 'Notify When a Pane Needs You (off in tmuxy.conf)'
              : ctx.pushState === 'denied'
                ? 'Notify When a Pane Needs You (blocked by the browser)'
                : 'Notify When a Pane Needs You',
            disabled:
              !ctx.notifyAllowed || ctx.pushState === 'denied' || ctx.pushState === 'working',
          },
        ),
    ),
  ),
  // The native blur only exists on macOS, and only the desktop app has a
  // window to make see-through.
  'core.transparency.toggle': (scope, item) =>
    scope.env.isTauri &&
    scope.env.isMac &&
    pinnable(
      'core.transparency.toggle',
      'Enable Window Transparency',
      PINNABLE.transparency,
      'transparency',
    )(scope, item),
};

/**
 * Debug: the local action trace and nothing else (docs/TRACING.md). The
 * settings are read when the submenu opens rather than held: the backend is
 * the authority (a DO_NOT_TRACK kill switch can refuse an enable).
 */
const DEBUG: Record<string, MenuEntry> = {
  'core.trace.toggle': withCtx(({ traceSettings: trace }) =>
    actionCheckbox(null, 'core.trace.toggle', trace?.enabled ?? false, {
      args: { enabled: !(trace?.enabled ?? false) },
      disabled: trace?.locked ?? false,
    }),
  ),
  'core.trace.level': withCtx(({ traceSettings: trace }): AppMenuNode[] => [
    { kind: 'header', label: 'Trace Level' },
    {
      kind: 'radio-group',
      id: 'trace-level',
      actionId: 'core.trace.level',
      value: trace?.level ?? 'shape',
      options: LEVELS.map((l) => ({
        value: l.value,
        label: l.label,
        disabled: !trace?.enabled,
        action: actionRun('core.trace.level', {}, { level: l.value }),
      })),
    },
  ]),
  // The trace file lives on the machine running the backend, so only the
  // desktop app can open it; a browser tab cannot.
  'core.trace.open': withCtx(
    ({ traceSettings: trace }, s) =>
      s.env.isTauri && actionItem(null, 'core.trace.open', { disabled: !trace?.enabled }),
  ),
  'core.trace.copy': withCtx(({ traceSettings: trace }) =>
    actionItem(null, 'core.trace.copy', { disabled: !trace?.path }),
  ),
  'core.trace.copy-path': withCtx(({ traceSettings: trace }) =>
    actionItem(null, 'core.trace.copy-path', { disabled: !trace?.enabled || !trace?.path }),
  ),
  'core.debug.copy-report': () => actionItem(null, 'core.debug.copy-report'),
  'core.debug.copy-state': () => actionItem(null, 'core.debug.copy-state'),
};

/**
 * The app's own items: about the app rather than a pane, tab or session.
 * The hamburger shows them last (Linux keeps Restart and Quit; a browser tab
 * has neither); on macOS they go in the `tmuxy` menu, where the platform
 * draws Quit itself.
 */
const APP: Record<string, MenuEntry> = {
  'core.menu.window': (scope) => scope.windowMenu,
  'core.plugins.app': (scope) =>
    pluginsSubmenu(scope.plugins, 'app', null, scope.ctx?.keybindings ?? null, scope.placed),
  'core.config.reload': notDemo(() => actionItem(null, 'core.config.reload')),
  'core.app.restart': (scope) => scope.env.isTauri && actionItem(null, 'core.app.restart'),
  'core.app.quit': (scope) =>
    scope.env.isTauri && !scope.env.isMac && actionItem(null, 'core.app.quit'),
};

const SELECTION: Record<string, MenuEntry> = {
  'core.selection.copy': () => actionItem(null, 'core.selection.copy'),
  'core.selection.send-keys': () => actionItem(null, 'core.selection.send-keys'),
  'core.plugins.selection': (scope) =>
    pluginItems(scope.plugins, 'selection', null, null, scope.placed),
};

export const APP_ENTRIES: Readonly<Record<string, MenuEntry>> = {
  ...SESSION,
  ...THEME,
  ...VIEW,
  ...DEBUG,
  ...APP,
  ...SELECTION,
};
