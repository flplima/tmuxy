import { appearancePrefs } from '../appearance';
import { reconcilePanelsOnLayout } from './sidebarPanels';
import { assign, sendTo } from 'xstate';
import { act, assignCtx, type Ctx, type EnqueueAction } from '../actionTypes';
import { invokeEvent } from '../../actors/tmuxActor';
import {
  applyTheme,
  applyThemeMode,
  applyCssVars,
  reloadThemeCss,
  setThemesList,
} from '../../../infra/themeManager';
import {
  applyFontSize,
  increaseFontSize,
  decreaseFontSize,
  terminalFontSize,
  DEFAULT_FONT_SIZE,
} from '../../../infra/fontSizeManager';
import { applyAppearance } from '../../../infra/appearanceManager';
import { DEFAULT_THEME, saveFontSizePrefs, saveThemePref } from '../../../infra/prefs';
import { DEFAULT_SIZE_POLICY, sameSizePolicy } from '../../../domain/gridFit';
import { PINNABLE } from '../../../domain/pins';
import { phoneKeys } from '../../../domain/ui/phoneAreas';
import {
  disablePush,
  enablePush,
  onNotificationFocus,
  readPushState,
  type PushState,
} from '../../../infra/pushNotifications';

function setFontSizes(enqueue: EnqueueAction, size: number, terminalOffset: number): void {
  applyFontSize(size, terminalOffset);
  saveFontSizePrefs(size, terminalOffset);
  enqueue(assign({ baseFontSize: size, terminalFontOffset: terminalOffset }));
  enqueue(sendTo('size', { type: 'REMEASURE' as const }));
}

/** From the size drawn, so a step at either end of the range is never lost in the offset. */
function stepTerminalFontSize(
  context: Pick<Ctx, 'baseFontSize' | 'terminalFontOffset'>,
  enqueue: EnqueueAction,
  step: (size: number) => number,
): void {
  const { baseFontSize: size, terminalFontOffset } = context;
  setFontSizes(enqueue, size, step(terminalFontSize(size, terminalFontOffset)) - size);
}

export const uiPrefsActions = {
  uiPrefs_applyTheme: act(({ event, context, enqueue }) => {
    if (event.type !== 'SET_THEME') return;
    // tmuxy.conf pins it: the config's theme stays, whatever asked.
    if (context.pinnedOptions.includes(PINNABLE.theme)) return;
    applyTheme(event.name, context.themeMode);
    saveThemePref(event.name, context.themeMode);
    enqueue(assign({ themeName: event.name }));
    // The theme is the session's, on every transport: tmux holds it, and
    // every other client watching — a phone, the desktop app — is sent it
    // (THEME_REV_CHANGED). localStorage only paints the next load's first
    // frame before the backend has answered.
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_theme', args: { name: event.name } })));
  }),

  uiPrefs_applyThemeMode: act(({ event, context, enqueue }) => {
    if (event.type !== 'SET_THEME_MODE') return;
    if (context.pinnedOptions.includes(PINNABLE.themeMode)) return;
    applyThemeMode(event.mode);
    saveThemePref(context.themeName, event.mode);
    enqueue(assign({ themeMode: event.mode }));
    // The session's, as the theme is (uiPrefs_applyTheme).
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_theme_mode', args: { mode: event.mode } })));
  }),

  // This device's notifications on or off. The permission prompt has to come
  // from the tap itself (WebKit refuses it a moment later), and this action
  // runs inside the menu's click: enablePush asks before it awaits anything.
  uiPrefs_togglePush: act(({ context, self, enqueue }) => {
    const report = (state: PushState) => self.send({ type: 'PUSH_STATE', state });
    if (context.pushState === 'on') {
      enqueue(assign({ pushState: 'working' as PushState }));
      void disablePush().then(report);
    } else if (context.notifyAllowed && ['off', 'unknown'].includes(context.pushState)) {
      enqueue(assign({ pushState: 'working' as PushState }));
      void enablePush().then(report);
    }
  }),

  uiPrefs_pushState: act(({ event, enqueue }) => {
    if (event.type !== 'PUSH_STATE') return;
    enqueue(assign({ pushState: event.state }));
  }),

  // Some client picked a theme or a mode (tmux's `<theme>:<mode>` moved):
  // read the settings again, which applies them. The first value is the one
  // the connection's own read already answered.
  uiPrefs_themeRevChanged: act(({ event, context, enqueue }) => {
    if (event.type !== 'THEME_REV_CHANGED') return;
    enqueue(assign({ themeRev: event.rev }));
    if (context.themeRev !== '') {
      enqueue(sendTo('tmux', { type: 'FETCH_THEME_SETTINGS' as const }));
    }
  }),

  uiPrefs_acceptThemeSettings: act(({ context, event, enqueue, self }) => {
    if (event.type !== 'THEME_SETTINGS_RECEIVED') return;
    // The first settings are the backend answering: read where this device's
    // notifications stand, and let a tapped one bring its pane forward.
    if (context.pushState === 'unknown') {
      void readPushState().then((state) => self.send({ type: 'PUSH_STATE', state }));
      onNotificationFocus((paneId) => self.send({ type: 'SELECT_PANE', paneId }));
    }
    const sizePolicy = event.appearance?.size ?? DEFAULT_SIZE_POLICY;
    if (!sameSizePolicy(sizePolicy, context.sizePolicy)) {
      enqueue(assign({ sizePolicy }));
      // The size this client asks for and the cell its grid is drawn in both
      // follow the policy.
      enqueue(sendTo('size', { type: 'RESEND_SIZE' as const }));
      enqueue.raise({ type: 'REFIT_GRID' as const });
    }
    // The appearance and the CSS variables have no client-side setting: the
    // config is their only source, so they always apply (and re-apply after
    // a source-file).
    if (event.appearance) applyAppearance(event.appearance);
    if (event.cssVars) applyCssVars(event.cssVars);
    enqueue(
      assign({
        ...appearancePrefs(event.appearance),
        processIcons: event.icons ?? {},
        pinnedOptions: event.pinned ?? [],
      }),
    );
    // The backend's theme is the one: tmux holds the session's, whichever
    // client picked it, and every client draws it (tmuxy.conf's when it pins
    // one). localStorage is only the cache the next load paints its first
    // frame with. The theme is applied HERE: a page that never ran main.tsx's
    // startup apply (a story) would otherwise have no stylesheet.
    applyTheme(event.theme, event.mode);
    saveThemePref(event.theme, event.mode);
    enqueue(assign({ themeName: event.theme, themeMode: event.mode }));
  }),

  // The blinking cursor is one setting for the machine, not one per client:
  // it lives in the tmux options the config seeds, so the flip goes to the
  // backend on every transport and comes back through THEME_SETTINGS_RECEIVED.
  uiPrefs_toggleCursorBlink: act(({ event, context, enqueue }) => {
    if (event.type !== 'TOGGLE_CURSOR_BLINK') return;
    if (context.pinnedOptions.includes(PINNABLE.cursorBlink)) return;
    const enabled = !context.cursorBlink;
    enqueue(assign({ cursorBlink: enabled }));
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_cursor_blink', args: { enabled } })));
  }),

  uiPrefs_toggleSmoothCursor: act(({ event, context, enqueue }) => {
    if (event.type !== 'TOGGLE_SMOOTH_CURSOR') return;
    if (context.pinnedOptions.includes(PINNABLE.smoothCursor)) return;
    const enabled = !context.smoothCursor;
    enqueue(assign({ smoothCursor: enabled }));
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_smooth_cursor', args: { enabled } })));
  }),

  uiPrefs_toggleOptionAsMeta: act(({ event, context, enqueue }) => {
    if (event.type !== 'TOGGLE_OPTION_AS_META') return;
    if (context.pinnedOptions.includes(PINNABLE.optionAsMeta)) return;
    const enabled = !context.optionAsMeta;
    enqueue(assign({ optionAsMeta: enabled }));
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_option_as_meta', args: { enabled } })));
  }),

  uiPrefs_toggleSendAsk: act(({ event, context, enqueue }) => {
    if (event.type !== 'TOGGLE_SEND_ASK') return;
    if (context.pinnedOptions.includes(PINNABLE.sendAsk)) return;
    const enabled = !context.sendAsk;
    enqueue(assign({ sendAsk: enabled }));
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_send_ask', args: { enabled } })));
  }),

  // The desktop app answers with fresh theme settings, which repaint the
  // surfaces (applyAppearance) as it puts every window's blur on or off.
  uiPrefs_toggleTransparency: act(({ event, context, enqueue }) => {
    if (event.type !== 'TOGGLE_TRANSPARENCY') return;
    if (context.pinnedOptions.includes(PINNABLE.transparency)) return;
    const enabled = !context.transparency;
    enqueue(assign({ transparency: enabled }));
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'set_transparency', args: { enabled } })));
  }),

  // The list is also how a theme that went away is noticed: a plugin's theme
  // goes with its plugin, a user's with its file. The page falls back to the
  // default rather than keeping a stylesheet nothing serves.
  uiPrefs_setAvailableThemes: act(({ event, context, enqueue }) => {
    if (event.type !== 'THEMES_LIST_RECEIVED') return;
    enqueue(assign({ availableThemes: event.themes }));
    // `auto` may mean another palette now: a theme's default is in the list.
    setThemesList(event.themes);
    const gone = event.themes.length > 0 && !event.themes.some((t) => t.name === context.themeName);
    if (gone) {
      applyTheme('default', context.themeMode);
      saveThemePref(DEFAULT_THEME.theme, context.themeMode);
      enqueue(assign({ themeName: 'default' }));
    }
  }),

  // A stylesheet under the config dir was saved: fetch the CSS again, and the
  // list, since the save may have been a theme added or removed.
  uiPrefs_reloadCss: act(({ enqueue }) => {
    reloadThemeCss();
    enqueue(sendTo('tmux', { type: 'FETCH_THEMES_LIST' as const }));
  }),

  uiPrefs_acceptUiLayout: act(({ context, event, enqueue }) => {
    if (event.type !== 'UI_LAYOUT_RECEIVED') return;
    enqueue(assign({ uiLayout: event.layout }));
    enqueue(sendTo('size', { type: 'SET_KEY_ROW', shown: phoneKeys(event.layout).length > 0 }));
    reconcilePanelsOnLayout(context, { ...context, uiLayout: event.layout }, enqueue);
  }),

  uiPrefs_acceptUiValues: act(({ event, enqueue }) => {
    if (event.type !== 'UI_VALUES_RECEIVED') return;
    enqueue(assign({ uiValues: event.values }));
  }),

  uiPrefs_refreshTextItems: act(({ event, enqueue }) => {
    if (event.type !== 'REFRESH_TEXT_ITEMS') return;
    enqueue(
      sendTo('tmux', {
        type: 'FETCH_TEXT_ITEMS' as const,
        command: event.command,
        ids: event.ids,
      }),
    );
  }),

  uiPrefs_acceptTextItems: act(({ event, context, enqueue }) => {
    if (event.type !== 'TEXT_ITEMS_LOADED') return;
    const same = Object.entries(event.values).every(([id, v]) => context.textItemValues[id] === v);
    if (same && Object.keys(event.values).length === Object.keys(context.textItemValues).length) {
      return;
    }
    enqueue(assign({ textItemValues: event.values }));
  }),

  // The backend writes the state layer and pushes the new layout back to
  // every client, this one included (UI_LAYOUT_RECEIVED).
  uiPrefs_editUiLayout: act(({ event, enqueue }) => {
    if (event.type !== 'EDIT_UI_LAYOUT') return;
    const { type: _type, ...args } = event;
    enqueue(sendTo('tmux', invokeEvent({ cmd: 'edit_ui_layout', args })));
  }),

  // --- Terminal profiles (docs/PROFILES.md) --------------------------------
  // The backend switches the session and repaints it through the theme
  // settings it pushes; the menu renders the profiles it answers with.

  uiPrefs_profileCall: act(({ event, enqueue }) => {
    if (event.type !== 'PROFILE_CALL') return;
    enqueue(sendTo('tmux', { type: 'PROFILE_CALL' as const, call: event.call }));
  }),

  uiPrefs_acceptProfiles: assignCtx(({ event }) => {
    if (event.type !== 'PROFILES_RECEIVED') return {};
    return { profiles: event.profiles };
  }),

  // --- Local action tracing (docs/TRACING.md) -----------------------------
  // Each mutation asks the backend and then re-reads it, rather than assuming
  // the request took: a kill switch can refuse an enable, and the level is
  // normalised server-side, so the menu must render the backend's answer.

  uiPrefs_fetchTraceSettings: act(({ enqueue }) => {
    enqueue(sendTo('tmux', { type: 'FETCH_TRACE_SETTINGS' as const }));
  }),

  uiPrefs_acceptTraceSettings: assignCtx(({ event }) => {
    if (event.type !== 'TRACE_SETTINGS_RECEIVED') return {};
    return { traceSettings: event.settings };
  }),

  uiPrefs_setTraceEnabled: act(({ event, enqueue }) => {
    if (event.type !== 'SET_TRACE_ENABLED') return;
    enqueue(sendTo('tmux', { type: 'SET_TRACE_ENABLED' as const, enabled: event.enabled }));
  }),

  uiPrefs_setTraceLevel: act(({ event, enqueue }) => {
    if (event.type !== 'SET_TRACE_LEVEL') return;
    enqueue(sendTo('tmux', { type: 'SET_TRACE_LEVEL' as const, level: event.level }));
  }),

  uiPrefs_openTraceFile: act(({ enqueue }) => {
    enqueue(sendTo('tmux', { type: 'OPEN_TRACE_FILE' as const }));
  }),

  uiPrefs_increaseFontSize: act(({ context, enqueue }) =>
    setFontSizes(enqueue, increaseFontSize(context.baseFontSize), context.terminalFontOffset),
  ),

  uiPrefs_decreaseFontSize: act(({ context, enqueue }) =>
    setFontSizes(enqueue, decreaseFontSize(context.baseFontSize), context.terminalFontOffset),
  ),

  uiPrefs_resetFontSize: act(({ enqueue }) => setFontSizes(enqueue, DEFAULT_FONT_SIZE, 0)),

  uiPrefs_increaseTerminalFontSize: act(({ context, enqueue }) =>
    stepTerminalFontSize(context, enqueue, increaseFontSize),
  ),

  uiPrefs_decreaseTerminalFontSize: act(({ context, enqueue }) =>
    stepTerminalFontSize(context, enqueue, decreaseFontSize),
  ),
};
