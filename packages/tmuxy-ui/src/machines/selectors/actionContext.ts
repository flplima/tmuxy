/**
 * The context keys a `when` reads (docs/CUSTOMIZATION.md, "Conditions"),
 * derived from the app machine's state for a scope: the pane and tab given,
 * or the active ones. Every value is a string; a key with nothing to say is
 * left out, which a bare-key test reads as false.
 */

import type { AppMachineContext } from '../types/context';
import type { ActionTarget } from '../../domain/actions/registry';
import type { WhenContext } from '../../domain/actions/when';
import { paneStateFor } from '../../domain/paneState';
import { MANAGED_OPTIONS } from '../../domain/tmuxyConstants.gen';

export type Platform = 'linux' | 'macos' | 'windows';

/** What the client is, which the machine does not hold: the host and its OS. */
export interface ClientEnv {
  readonly isTauri: boolean;
  readonly platform: Platform;
}

export interface ContextExtras {
  /** Text is selected in the terminal (the DOM's selection, outside the machine). */
  readonly selection?: boolean;
}

const flag = (on: boolean | undefined): string => (on ? 'true' : 'false');
const onOff = (on: boolean): string => (on ? 'on' : 'off');

type ContextSlice = Pick<
  AppMachineContext,
  | 'panes'
  | 'windows'
  | 'activePaneId'
  | 'activeWindowId'
  | 'sessionName'
  | 'sidebars'
  | 'plugins'
  | 'phoneLayout'
  | 'themeName'
  | 'themeMode'
  | 'cursorBlink'
  | 'sendAsk'
  | 'transparency'
  | 'notifyAllowed'
>;

/** The `@tmuxy-*` values the client holds, by the name `option.<name>` reads. */
function optionKeys(ctx: ContextSlice): Record<string, string> {
  const name = (option: string) => `option.${option.replace(/^@tmuxy-/, '')}`;
  return {
    [name(MANAGED_OPTIONS.theme)]: ctx.themeName,
    [name(MANAGED_OPTIONS.themeMode)]: ctx.themeMode,
    [name(MANAGED_OPTIONS.cursorBlink)]: onOff(ctx.cursorBlink),
    [name(MANAGED_OPTIONS.sendAsk)]: onOff(ctx.sendAsk),
    [name(MANAGED_OPTIONS.transparency)]: onOff(ctx.transparency),
    'option.notify': onOff(ctx.notifyAllowed),
  };
}

export function actionContext(
  ctx: ContextSlice,
  env: ClientEnv,
  target: ActionTarget = {},
  extras: ContextExtras = {},
): WhenContext {
  const paneId = target.paneId ?? ctx.activePaneId;
  const pane = ctx.panes.find((p) => p.tmuxId === paneId);
  const windowId = target.windowId ?? pane?.windowId ?? ctx.activeWindowId;
  const tab = ctx.windows.find((w) => w.id === windowId);
  const paneWindow = pane && ctx.windows.find((w) => w.id === pane.windowId);
  const client = ctx.phoneLayout ? 'phone' : env.isTauri ? 'desktop' : 'web';

  const keys: Record<string, string | undefined> = {
    platform: env.platform,
    desktop: flag(client === 'desktop'),
    web: flag(client === 'web'),
    phone: flag(client === 'phone'),
    'session.name': ctx.sessionName,
    'sidebar.left.open': flag(ctx.sidebars.left.open),
    'sidebar.right.open': flag(ctx.sidebars.right.open),
    selection: flag(extras.selection ?? pane?.selectionPresent),
    ...optionKeys(ctx),
  };
  for (const plugin of ctx.plugins) keys[`plugin.${plugin.name}`] = 'true';
  if (pane) {
    keys['pane.command'] = pane.command;
    keys['pane.state'] = paneStateFor(pane);
    keys['pane.widget'] = pane.paneWidget ?? '';
    // tmux zooms a window's active pane.
    keys['pane.zoomed'] = flag(Boolean(paneWindow?.zoomed) && pane.active);
    keys['pane.float'] = flag(paneWindow?.windowType === 'float');
  }
  if (tab) {
    keys['tab.active'] = flag(tab.id === ctx.activeWindowId);
    keys['tab.zoomed'] = flag(tab.zoomed);
    keys['tab.panes'] = String(ctx.panes.filter((p) => p.windowId === tab.id).length);
    keys['tab.name'] = tab.name;
  }
  return keys;
}
