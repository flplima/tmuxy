/**
 * How each action of the registry (`domain/actions/registry.ts`) runs: an
 * op, an app machine event, a verb the surface showing it answers itself
 * (a field, a dialog, a native call), or an app command. A menu item, a
 * palette row and a client key all carry the `ActionRun` of the action they
 * name, so the three cannot disagree.
 */

import type { AppMachineEvent } from './types/events';
import { TmuxOp } from '../domain/commands';
import { profileRequest } from '../domain/backendCalls';
import type { ThemeMode, TraceLevel } from '../domain/wireSettings';
import type { WindowStyleSlug } from '../domain/guiWindows';
import {
  actionDef,
  argNumber,
  argString,
  targetPane,
  type ActionArgs,
  type ActionTarget,
  type CoreActionId,
  type MenuLocal,
  type OpActionId,
  type PhoneKeyPress,
  type ProfileDialogKind,
} from '../domain/actions/registry';

/** What the app does itself, beside the machine: restarting its own process. */
export type AppCommand = 'restart-app';

export type ActionRun =
  | { kind: 'op'; op: TmuxOp }
  | { kind: 'event'; event: AppMachineEvent }
  | { kind: 'local'; local: MenuLocal }
  | { kind: 'command'; id: AppCommand };

type RunBuilder = (target: ActionTarget, args: ActionArgs) => ActionRun;

const event =
  (build: (target: ActionTarget, args: ActionArgs) => AppMachineEvent): RunBuilder =>
  (target, args) => ({ kind: 'event', event: build(target, args) });
const send = (e: AppMachineEvent): RunBuilder => event(() => e);
const local =
  (l: MenuLocal): RunBuilder =>
  () => ({ kind: 'local', local: l });

const phoneKey =
  (build: (args: ActionArgs) => PhoneKeyPress): RunBuilder =>
  (_t, args) => ({ kind: 'local', local: { verb: 'phone-key', press: build(args) } });

/** The pane a pane action names: the one given, or none for the active one. */
const paneOf = (target: ActionTarget) => target.paneId ?? undefined;

const RUNS: Record<Exclude<CoreActionId, OpActionId>, RunBuilder> = {
  'core.pane.rename': local({ verb: 'rename' }),
  'core.pane.prompt-previous': event((t) => ({
    type: 'PROMPT_JUMP',
    paneId: paneOf(t),
    direction: 'previous',
  })),
  'core.pane.prompt-next': event((t) => ({
    type: 'PROMPT_JUMP',
    paneId: paneOf(t),
    direction: 'next',
  })),
  'core.pane.copy-last-output': event((t) => ({ type: 'COPY_LAST_OUTPUT', paneId: paneOf(t) })),
  // The group-aware close swaps a sibling into view and degroups the
  // survivor, which a raw kill-pane does not. With no pane named, the
  // machine closes the one the keyboard is in.
  'core.pane.close': event((t) => ({ type: 'CLOSE_PANE', paneId: t.paneId ?? null })),
  'core.preview.call': event((t, a) => ({
    type: 'CALL_PREVIEW_METHOD',
    paneId: targetPane(t),
    method: argString(a, 'method'),
  })),
  'core.preview.close': event((t) => ({
    type: 'DISPATCH_OP',
    op: TmuxOp.SendKeys({ target: targetPane(t), keys: 'C-c' }),
  })),

  'core.tab.new': send({ type: 'CREATE_TAB' }),
  'core.overview.toggle': send({ type: 'TOGGLE_TAB_OVERVIEW' }),
  'core.tab.stack-toggle': event((t) => ({
    type: 'TOGGLE_STACKED_PANES',
    ...(t.windowId ? { windowId: t.windowId } : {}),
  })),
  // A tab named: the surface showing it renames in its own field. None: the
  // active tab, renamed in the strip.
  'core.tab.rename': (t, a) =>
    t.windowId ? local({ verb: 'rename' })(t, a) : send({ type: 'RENAME_ACTIVE_TAB' })(t, a),
  'core.tab.move-left': send({ type: 'MOVE_ACTIVE_TAB', by: -1 }),
  'core.tab.move-right': send({ type: 'MOVE_ACTIVE_TAB', by: 1 }),

  'core.session.new': event((_t, a) => {
    const name = argString(a, 'name');
    return { type: 'NEW_SESSION', ...(name ? { name } : {}) };
  }),
  'core.session.detach': send({ type: 'DETACH_CLIENT' }),
  'core.session.kill': local({ verb: 'confirm-kill-session' }),
  // A `switch-client`: a change to this client alone, which is why a viewer
  // may do it as freely as a writer.
  'core.session.switch': event((_t, a) => ({
    type: 'SWITCH_SESSION',
    sessionName: argString(a, 'name'),
  })),
  'core.session.restore': event((_t, a) => ({
    type: 'RESTORE_SESSION',
    sessionName: argString(a, 'name'),
  })),
  'core.server.connect': event((_t, a) => ({
    type: 'CONNECT_SERVER',
    serverId: argString(a, 'id'),
  })),
  'core.server.connect-ssh': send({ type: 'OPEN_CONNECT_FLOAT' }),

  'core.palette.open': send({ type: 'TOGGLE_PALETTE', mode: 'all' }),
  'core.palette.go-to': send({ type: 'TOGGLE_PALETTE', mode: 'go' }),
  'core.theme.mode': event((_t, a) => ({
    type: 'SET_THEME_MODE',
    mode: argString(a, 'mode') as ThemeMode,
  })),
  'core.theme.set': event((_t, a) => ({ type: 'SET_THEME', name: argString(a, 'name') })),
  'core.profile.use': event((_t, a) => ({
    type: 'PROFILE_CALL',
    call: profileRequest('use_profile', { name: argString(a, 'name') }),
  })),
  'core.profile.dialog': (_t, a) => ({
    kind: 'local',
    local: { verb: 'profile-dialog', dialog: argString(a, 'dialog') as ProfileDialogKind },
  }),
  'core.activity.toggle': send({ type: 'TOGGLE_ACTIVITY' }),
  'core.activity.most-urgent': send({ type: 'ACTIVITY_GO_MOST_URGENT' }),
  'core.font.bigger': send({ type: 'INCREASE_FONT_SIZE' }),
  'core.font.smaller': send({ type: 'DECREASE_FONT_SIZE' }),
  'core.font.reset': send({ type: 'RESET_FONT_SIZE' }),
  'core.terminal-font.bigger': send({ type: 'INCREASE_TERMINAL_FONT_SIZE' }),
  'core.terminal-font.smaller': send({ type: 'DECREASE_TERMINAL_FONT_SIZE' }),
  'core.cursor-blink.toggle': send({ type: 'TOGGLE_CURSOR_BLINK' }),
  'core.smooth-cursor.toggle': send({ type: 'TOGGLE_SMOOTH_CURSOR' }),
  'core.option-as-meta.toggle': send({ type: 'TOGGLE_OPTION_AS_META' }),
  'core.send-ask.toggle': send({ type: 'TOGGLE_SEND_ASK' }),
  'core.notify.toggle': send({ type: 'TOGGLE_PUSH' }),
  'core.transparency.toggle': send({ type: 'TOGGLE_TRANSPARENCY' }),
  'core.sidebar.left.toggle': send({ type: 'TOGGLE_SIDEBAR', side: 'left' }),
  'core.sidebar.right.toggle': send({ type: 'TOGGLE_SIDEBAR', side: 'right' }),
  'core.sidebar.left.show-panel': event((_t, a) => ({
    type: 'SHOW_SIDEBAR_PANEL',
    side: 'left',
    id: argString(a, 'id'),
  })),
  'core.sidebar.right.show-panel': event((_t, a) => ({
    type: 'SHOW_SIDEBAR_PANEL',
    side: 'right',
    id: argString(a, 'id'),
  })),
  'core.keys.toggle': send({ type: 'TOGGLE_KEYS_VIEW' }),
  'core.keys.send': phoneKey((a) => ({ kind: 'key', key: argString(a, 'key') })),
  'core.keys.latch': phoneKey((a) => ({
    kind: 'modifier',
    modifier: argString(a, 'modifier') === 'alt' ? 'alt' : 'ctrl',
  })),
  'core.keys.prefix': phoneKey(() => ({ kind: 'prefix' })),
  'core.keys.keyboard': phoneKey(() => ({ kind: 'keyboard' })),
  'core.keys.dictate': phoneKey(() => ({ kind: 'mic' })),
  'core.menus.hide': event((_t, a) => ({
    type: 'EDIT_UI_LAYOUT',
    op: 'hide',
    id: argString(a, 'id'),
  })),
  'core.menus.reset': send({ type: 'EDIT_UI_LAYOUT', op: 'reset' }),
  'core.customize.toggle': send({ type: 'OPEN_CUSTOMIZE' }),

  'core.trace.toggle': event((_t, a) => ({
    type: 'SET_TRACE_ENABLED',
    enabled: Boolean(a.enabled),
  })),
  'core.trace.level': event((_t, a) => ({
    type: 'SET_TRACE_LEVEL',
    level: argString(a, 'level') as TraceLevel,
  })),
  'core.trace.open': send({ type: 'OPEN_TRACE_FILE' }),
  'core.trace.copy': local({ verb: 'copy-trace' }),
  'core.trace.copy-path': local({ verb: 'copy-trace-path' }),
  'core.debug.copy-report': local({ verb: 'copy-bug-report' }),
  'core.debug.copy-state': local({ verb: 'copy-app-state' }),

  'core.app.restart': () => ({ kind: 'command', id: 'restart-app' }),
  'core.app.quit': local({ verb: 'quit' }),
  'core.window.new': local({ verb: 'window-new' }),
  'core.window.style': (_t, a) => ({
    kind: 'local',
    local: { verb: 'window-style', slug: argString(a, 'slug') as WindowStyleSlug },
  }),
  'core.window.close': local({ verb: 'window-close' }),
  'core.window.focus': (_t, a) => ({
    kind: 'local',
    local: { verb: 'window-focus', index: argNumber(a, 'index') },
  }),

  'core.selection.copy': local({ verb: 'copy-selection' }),
  'core.selection.send-keys': local({ verb: 'send-selection' }),
};

const NO_TARGET: ActionTarget = {};
const NO_ARGS: ActionArgs = {};

/** What running `id` for `target` with `args` does. */
export function actionRun(
  id: CoreActionId,
  target: ActionTarget = NO_TARGET,
  args: ActionArgs = NO_ARGS,
): ActionRun {
  const op = actionDef(id).op;
  if (op) return { kind: 'op', op: op(target, args) };
  return RUNS[id as Exclude<CoreActionId, OpActionId>](target, args);
}
