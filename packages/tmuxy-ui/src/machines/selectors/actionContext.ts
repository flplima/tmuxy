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
import type { TmuxPane, TmuxWindow } from '../../domain/client';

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
  | 'smoothCursor'
  | 'optionAsMeta'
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
    [name(MANAGED_OPTIONS.smoothCursor)]: onOff(ctx.smoothCursor),
    [name(MANAGED_OPTIONS.optionAsMeta)]: onOff(ctx.optionAsMeta),
    [name(MANAGED_OPTIONS.sendAsk)]: onOff(ctx.sendAsk),
    [name(MANAGED_OPTIONS.transparency)]: onOff(ctx.transparency),
    'option.notify': onOff(ctx.notifyAllowed),
  };
}

/** The keys of the pane in scope. */
function paneKeys(ctx: ContextSlice, pane: TmuxPane): Record<string, string> {
  const window = ctx.windows.find((w) => w.id === pane.windowId);
  return {
    'pane.command': pane.command,
    'pane.state': paneStateFor(pane),
    'pane.widget': pane.paneWidget ?? '',
    // tmux zooms a window's active pane.
    'pane.zoomed': flag(Boolean(window?.zoomed) && pane.active),
    'pane.float': flag(window?.windowType === 'float'),
  };
}

/** The keys of the tab in scope. */
function tabKeys(ctx: ContextSlice, tab: TmuxWindow): Record<string, string> {
  return {
    'tab.active': flag(tab.id === ctx.activeWindowId),
    'tab.zoomed': flag(tab.zoomed),
    'tab.panes': String(ctx.panes.filter((p) => p.windowId === tab.id).length),
    'tab.name': tab.name,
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
  const client = ctx.phoneLayout ? 'phone' : env.isTauri ? 'desktop' : 'web';
  const plugins = ctx.plugins.map((plugin) => [`plugin.${plugin.name}`, 'true']);
  return {
    platform: env.platform,
    desktop: flag(client === 'desktop'),
    web: flag(client === 'web'),
    phone: flag(client === 'phone'),
    'session.name': ctx.sessionName,
    'sidebar.left.open': flag(ctx.sidebars.left.open),
    'sidebar.right.open': flag(ctx.sidebars.right.open),
    selection: flag(extras.selection ?? pane?.selectionPresent),
    ...optionKeys(ctx),
    ...Object.fromEntries(plugins),
    ...(pane ? paneKeys(ctx, pane) : {}),
    ...(tab ? tabKeys(ctx, tab) : {}),
  };
}
