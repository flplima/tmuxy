/**
 * Window: the desktop app's OS windows and their styles. The surface fetches
 * both when the submenu opens: other windows open and close windows, and the
 * style is the OS's answer.
 */

import {
  WINDOW_STYLES,
  type GuiWindowInfo,
  type WindowStyleSlug,
} from '../../../domain/guiWindows';
import { separator, tidy, type MenuEnv } from '../../../domain/menus/spec';
import { actionCheckbox, actionItem, local, type AppMenuNode } from './actions';
import { appShortcutAccelerator, appShortcutHint } from '../../../domain/appShortcuts';

export interface WindowMenuState {
  windows: ReadonlyArray<GuiWindowInfo>;
  style: WindowStyleSlug;
}

export function windowMenuSpec(env: MenuEnv, state: WindowMenuState): AppMenuNode {
  // The keys Cmd+1…9 listen for (`windowShortcut`): bare Cmd on a Mac,
  // Ctrl+Shift elsewhere, written for the in-app menu and the native one.
  const shortcut = (key: string) =>
    env.isMac
      ? { keyHint: `cmd+${key}`, accelerator: `Cmd+${key.toUpperCase()}` }
      : { keyHint: `ctrl+shift+${key}`, accelerator: `Ctrl+Shift+${key.toUpperCase()}` };
  return {
    kind: 'submenu',
    id: 'menu-window',
    label: 'Window',
    onOpen: local({ verb: 'window-refresh' }),
    children: tidy([
      actionItem(null, 'core.window.new', {
        keyHint: appShortcutHint('core.window.new', env.isMac),
        accelerator: appShortcutAccelerator('core.window.new', env.isMac),
      }),
      separator,
      {
        kind: 'submenu',
        id: 'menu-window-style',
        label: 'Window Style',
        children: WINDOW_STYLES.map((s) =>
          actionCheckbox(null, 'core.window.style', state.style === s.slug, {
            id: `window-style-${s.slug}`,
            label: s.label,
            args: { slug: s.slug },
          }),
        ),
      },
      separator,
      { kind: 'predefined', which: 'minimize' },
      { kind: 'predefined', which: 'maximize' },
      separator,
      // Not the predefined item: its Cmd+W is the pane's. Closing the OS
      // window takes Cmd+Shift+W, Ctrl+Shift+Q off a Mac (`appShortcuts.ts`).
      actionItem(null, 'core.window.close', {
        keyHint: appShortcutHint('core.window.close', env.isMac),
        accelerator: appShortcutAccelerator('core.window.close', env.isMac),
      }),
      state.windows.length > 0 && separator,
      ...state.windows.map(
        (w): AppMenuNode =>
          actionCheckbox(null, 'core.window.focus', w.focused, {
            id: `window-focus-${w.index}`,
            label: w.title,
            args: { index: w.index },
            ...shortcut(String(w.index)),
          }),
      ),
    ]),
  };
}
