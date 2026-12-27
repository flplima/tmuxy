/**
 * The action registry: every thing tmuxy's chrome can run, one id each
 * (docs/CUSTOMIZATION.md, "Actions"). Menus, the palette (which lists what
 * the menus hold), key hints and the client's own keys all name an id here;
 * none carries its own copy of what an item does or what it is called.
 *
 * An entry is data: its title, icon, scope, args and `when`, the menu item id
 * it is known by, and what its key hint names. How a non-op action runs is an
 * app machine event, so that half lives a layer up
 * (`machines/actions/runAction.ts`); an op action carries its `TmuxOp`
 * builder here.
 *
 * Families are one action with args (pick a theme, switch to a session). A
 * plugin's actions are `<plugin>.<id>` and are not listed here.
 */

import { detachClient, renameSessionPrompt, renameWindowPrompt, TmuxOp } from '../commands';
import { script } from '../commandHelpers';
import type { PaneId, WindowId } from '../ids';
import { COPY_MODE_ICON, SEND_KEYS_ICON, type MenuIconName } from '../menus/icons';
import type { WindowStyleSlug } from '../guiWindows';

/** What an action acts on: nothing, a pane, a tab, or the selected text. */
export type ScopeKind = 'none' | 'pane' | 'tab' | 'selection';

/** The pane or tab an action is run for; absent or null means the active one. */
export interface ActionTarget {
  readonly paneId?: PaneId | null;
  readonly windowId?: WindowId | null;
}

export type ArgType = 'string' | 'number' | 'boolean';
export type ActionArgs = Readonly<Record<string, string | number | boolean | undefined>>;

/** View > Profiles' dialogs: a name to type, or a delete to confirm. */
export type ProfileDialogKind = 'new' | 'duplicate' | 'rename' | 'delete';

/**
 * What a key of the phone's key row presses (`phone.keys`): a key as the
 * keyboard would type it, a latch of ctrl or alt for the next key, the
 * bindings' prefix, the phone's keyboard, or dictation.
 */
export type PhoneKeyPress =
  | { kind: 'key'; key: string }
  | { kind: 'modifier'; modifier: 'ctrl' | 'alt' }
  | { kind: 'prefix' }
  | { kind: 'keyboard' }
  | { kind: 'mic' };

/** Something the surface showing the menu does itself: a dialog, a field, a native call. */
export type MenuLocal =
  /** Rename the pane or tab the menu is about, in the field the surface owns. */
  | { verb: 'rename' }
  | { verb: 'confirm-kill-session' }
  | { verb: 'profile-dialog'; dialog: ProfileDialogKind }
  | { verb: 'copy-app-state' }
  | { verb: 'copy-trace' }
  | { verb: 'copy-bug-report' }
  | { verb: 'copy-trace-path' }
  | { verb: 'quit' }
  | { verb: 'window-refresh' }
  | { verb: 'window-new' }
  | { verb: 'window-close' }
  | { verb: 'window-style'; slug: WindowStyleSlug }
  | { verb: 'window-focus'; index: number }
  | { verb: 'copy-selection' }
  | { verb: 'send-selection' }
  /** A plugin's selection action: the selection menu sends the text with it. */
  | { verb: 'plugin-selection'; plugin: string; action: string }
  /** A key the phone's key row presses itself, through the keyboard path. */
  | { verb: 'phone-key'; press: PhoneKeyPress };

export interface ActionDef {
  readonly title: string;
  readonly icon?: MenuIconName;
  readonly scope: ScopeKind;
  /** Offered only while this holds (`when.ts`); absent means always. */
  readonly when?: string;
  /** The args it takes, by name and type. */
  readonly args?: Readonly<Record<string, ArgType>>;
  /**
   * The menu item id it is known by, which tests, the palette's recent list
   * and docs/FEATURES*.md name. `prefix*` when the item id is built from the
   * args.
   */
  readonly menu?: string;
  /** For an op action: the op, for a target and args. */
  readonly op?: (target: ActionTarget, args: ActionArgs) => TmuxOp;
  /**
   * What its key hint names: `'op'` for the action's own op with no target,
   * or the op the binding runs where the item runs something else.
   */
  readonly keyOp?: 'op' | TmuxOp;
  /** A fixed key the surface answers itself, when tmux has no binding for it. */
  readonly chord?: string;
  /** It ends something that does not come back, and asks nothing first. */
  readonly destructive?: boolean;
  /**
   * It types, pastes or sends keys into a pane, or changes whether the user
   * is asked before a send: only the user's own click or key runs it, never a
   * run request (`tmuxy ui run`).
   */
  readonly input?: boolean;
}

export const argString = (args: ActionArgs, name: string): string => String(args[name] ?? '');
export const argNumber = (args: ActionArgs, name: string): number => Number(args[name] ?? 0);

/** The pane an action needs, for one whose scope has no "active pane" fallback. */
export function targetPane(target: ActionTarget): PaneId {
  if (!target.paneId) throw new Error('this action needs a pane');
  return target.paneId;
}

/** A pane action that runs one op, scope-free, its key hint the op's binding. */
const paneOp = (title: string, icon: MenuIconName, menu: string, op: () => TmuxOp) =>
  ({ title, icon, scope: 'pane', menu, op, keyOp: 'op' }) as const;

export const CORE_ACTIONS = {
  // Pane
  'core.pane.rename': { title: 'Rename Pane', icon: 'rename', scope: 'pane', menu: 'pane-rename' },
  'core.pane.split-below': paneOp('Split Pane Below', 'split-below', 'pane-split-below', () =>
    TmuxOp.Split({ direction: 'horizontal' }),
  ),
  'core.pane.split-right': paneOp('Split Pane Right', 'split-right', 'pane-split-right', () =>
    TmuxOp.Split({ direction: 'vertical' }),
  ),
  'core.pane.next': paneOp('Next Pane', 'next', 'pane-next', () =>
    TmuxOp.CyclePane({ windowId: null }),
  ),
  'core.pane.previous': paneOp('Previous Pane', 'previous', 'pane-previous', () =>
    TmuxOp.LastPane(),
  ),
  'core.pane.swap-previous': paneOp('Swap with Previous', 'swap', 'pane-swap-prev', () =>
    TmuxOp.SwapAdjacent({ direction: 'U' }),
  ),
  'core.pane.swap-next': paneOp('Swap with Next', 'swap', 'pane-swap-next', () =>
    TmuxOp.SwapAdjacent({ direction: 'D' }),
  ),
  // Mark and unmark act on the focused pane (a context menu focuses its pane
  // first); swap and join take tmux's default source, the marked pane.
  'core.pane.mark': paneOp('Mark Pane', 'mark', 'pane-mark', () =>
    TmuxOp.MarkPane({ marked: true }),
  ),
  'core.pane.unmark': paneOp('Unmark Pane', 'mark', 'pane-unmark', () =>
    TmuxOp.MarkPane({ marked: false }),
  ),
  'core.pane.swap-marked': paneOp('Swap with Marked Pane', 'swap', 'pane-swap-marked', () =>
    TmuxOp.SwapMarked(),
  ),
  'core.pane.join-marked': paneOp('Join Marked Pane Here', 'join', 'pane-join-marked', () =>
    TmuxOp.JoinMarked(),
  ),
  'core.pane.move-to-new-tab': paneOp('Move to New Tab', 'move-out', 'pane-move-new-tab', () =>
    TmuxOp.BreakPane({ paneId: null }),
  ),
  'core.pane.group-add': paneOp('Add Pane to Group', 'group', 'pane-add-to-group', () =>
    TmuxOp.GroupAdd({ pane: null }),
  ),
  'core.pane.copy-mode': paneOp('Copy Mode', COPY_MODE_ICON, 'pane-copy-mode', () =>
    TmuxOp.EnterCopyMode({ paneId: null }),
  ),
  'core.pane.paste': {
    ...paneOp('Paste', 'paste', 'pane-paste', () => TmuxOp.PasteBuffer()),
    input: true,
  },
  'core.pane.clear': {
    ...paneOp('Clear Screen', 'clear', 'pane-clear', () => TmuxOp.ClearPane()),
    input: true,
  },
  'core.pane.zoom': paneOp('Zoom Pane', 'zoom', 'view-zoom', () =>
    TmuxOp.ZoomToggle({ paneId: null }),
  ),
  'core.pane.prompt-previous': {
    title: 'Previous Prompt',
    icon: 'previous',
    scope: 'pane',
    menu: 'pane-prompt-previous',
  },
  'core.pane.prompt-next': {
    title: 'Next Prompt',
    icon: 'next',
    scope: 'pane',
    menu: 'pane-prompt-next',
  },
  'core.pane.copy-last-output': {
    title: 'Copy Last Output',
    icon: COPY_MODE_ICON,
    scope: 'pane',
    menu: 'pane-copy-last-output',
  },
  'core.pane.close': {
    title: 'Close Pane',
    icon: 'close',
    scope: 'pane',
    menu: 'pane-close',
    keyOp: TmuxOp.KillPane({ paneId: null }),
    destructive: true,
  },
  'core.pane.revive': {
    title: 'Revive Agent Session',
    icon: 'restart',
    scope: 'pane',
    menu: 'pane-revive',
    op: (target) => TmuxOp.ReviveAgent({ paneId: targetPane(target) }),
  },
  'core.preview.call': {
    title: 'Call Page Method',
    scope: 'pane',
    menu: 'preview-call:*',
    args: { method: 'string' },
    input: true,
  },
  'core.preview.close': {
    title: 'Close Preview',
    scope: 'pane',
    menu: 'widget:preview-close',
    chord: 'ctrl+c',
    input: true,
  },

  // Tab
  'core.tab.new': {
    title: 'New Tab',
    icon: 'new',
    scope: 'none',
    menu: 'tab-new',
    keyOp: TmuxOp.NewWindow(),
  },
  'core.overview.toggle': {
    title: 'Show All Tabs',
    icon: 'tabs',
    scope: 'none',
    menu: 'tab-overview',
  },
  'core.tab.next': {
    title: 'Next Tab',
    scope: 'none',
    menu: 'tab-next',
    op: () => TmuxOp.SelectWindow({ target: 'next' }),
    keyOp: 'op',
  },
  'core.tab.previous': {
    title: 'Previous Tab',
    scope: 'none',
    menu: 'tab-previous',
    op: () => TmuxOp.SelectWindow({ target: 'previous' }),
    keyOp: 'op',
  },
  'core.tab.last': {
    title: 'Last Tab',
    scope: 'none',
    menu: 'tab-last',
    op: () => TmuxOp.LastWindow(),
    keyOp: 'op',
  },
  // The binding (`prefix p S`) runs the stack script; the hint names it.
  'core.tab.stack-toggle': {
    title: 'Stacked Panes',
    scope: 'tab',
    menu: 'tab-stack-toggle',
    keyOp: TmuxOp.RawCommand({ command: script('stack', 'toggle', '#{window_id}') }),
  },
  // The item renames in the strip, where the name is; the binding (`prefix ,`)
  // still opens tmux's prompt, and the hint names the binding.
  'core.tab.rename': {
    title: 'Rename Tab',
    icon: 'rename',
    scope: 'tab',
    menu: 'tab-rename',
    keyOp: renameWindowPrompt(),
  },
  'core.tab.close': {
    title: 'Close Tab',
    icon: 'close',
    scope: 'tab',
    menu: 'tab-close',
    op: (target) => TmuxOp.KillWindow({ windowId: target.windowId ?? null }),
    keyOp: 'op',
    destructive: true,
  },
  'core.tab.move-left': { title: 'Move Tab Left', scope: 'none' },
  'core.tab.move-right': { title: 'Move Tab Right', scope: 'none' },

  // Session and server
  'core.session.new': {
    title: 'New Session',
    icon: 'new',
    scope: 'none',
    menu: 'session-new',
    args: { name: 'string' },
  },
  'core.session.rename': {
    title: 'Rename Session',
    icon: 'rename',
    scope: 'none',
    menu: 'session-rename',
    op: () => renameSessionPrompt(),
    keyOp: 'op',
  },
  // A deliberate detach, so the backend's monitor does not reattach.
  'core.session.detach': {
    title: 'Detach Session',
    icon: 'detach',
    scope: 'none',
    menu: 'session-detach',
    keyOp: detachClient(),
    destructive: true,
  },
  'core.session.kill': {
    title: 'Kill Session…',
    icon: 'trash',
    scope: 'none',
    menu: 'session-kill',
  },
  'core.session.switch': {
    title: 'Switch to Session',
    scope: 'none',
    menu: 'session:*',
    args: { name: 'string' },
  },
  'core.session.restore': {
    title: 'Restore Session',
    scope: 'none',
    menu: 'restore:*',
    args: { name: 'string' },
  },
  'core.server.connect': {
    title: 'Connect to Server',
    scope: 'none',
    menu: 'server:*',
    args: { id: 'string' },
  },
  'core.server.connect-ssh': {
    title: 'Connect over SSH…',
    icon: 'connect',
    scope: 'none',
    when: 'desktop',
    menu: 'session-connect',
  },
  // tmuxy's own config, NOT ~/.tmux.conf: sourcing the user's vanilla tmux
  // config would drag their default-server bindings into the tmuxy socket.
  'core.config.reload': {
    title: 'Reload Config',
    icon: 'reload',
    scope: 'none',
    menu: 'session-reload-config',
    op: () => TmuxOp.SourceConfig(),
  },

  // View
  'core.palette.open': {
    title: 'Command Palette…',
    icon: 'search',
    scope: 'none',
    menu: 'view-palette',
  },
  'core.palette.go-to': {
    title: 'Go to Session, Tab or Pane…',
    icon: 'go-to',
    scope: 'none',
    menu: 'view-go-to',
  },
  'core.theme.mode': {
    title: 'Theme Mode',
    scope: 'none',
    menu: 'theme-mode-*',
    args: { mode: 'string' },
  },
  'core.theme.set': {
    title: 'Theme',
    scope: 'none',
    menu: 'theme-set-*',
    args: { name: 'string' },
  },
  'core.profile.use': {
    title: 'Use Profile',
    scope: 'none',
    menu: 'profile-use-*',
    args: { name: 'string' },
  },
  'core.profile.dialog': {
    title: 'Edit Profiles…',
    scope: 'none',
    menu: 'profile-*',
    args: { dialog: 'string' },
  },
  'core.activity.toggle': { title: 'Activity', icon: 'tabs', scope: 'none', menu: 'view-activity' },
  'core.activity.most-urgent': {
    title: 'Go to the Pane That Needs You',
    icon: 'next',
    scope: 'none',
    menu: 'view-activity-most-urgent',
  },
  'core.layout.select': {
    title: 'Layout',
    scope: 'tab',
    menu: 'view-layout-*',
    args: { layout: 'string' },
    op: (_target, args) => TmuxOp.SelectLayout({ layout: argString(args, 'layout') }),
    keyOp: 'op',
  },
  'core.font.bigger': {
    title: 'Make Text Bigger',
    icon: 'text-bigger',
    scope: 'none',
    menu: 'view-font-bigger',
  },
  'core.font.smaller': {
    title: 'Make Text Smaller',
    icon: 'text-smaller',
    scope: 'none',
    menu: 'view-font-smaller',
  },
  'core.font.reset': {
    title: 'Make Text Normal Size',
    icon: 'text-normal',
    scope: 'none',
    menu: 'view-font-reset',
  },
  'core.terminal-font.bigger': {
    title: 'Make Terminal Text Bigger',
    icon: 'text-bigger',
    scope: 'none',
    menu: 'view-terminal-font-bigger',
  },
  'core.terminal-font.smaller': {
    title: 'Make Terminal Text Smaller',
    icon: 'text-smaller',
    scope: 'none',
    menu: 'view-terminal-font-smaller',
  },
  'core.cursor-blink.toggle': {
    title: 'Blinking Cursor',
    scope: 'none',
    menu: 'view-cursor-blink',
  },
  'core.smooth-cursor.toggle': {
    title: 'Smooth Cursor',
    scope: 'none',
    menu: 'view-smooth-cursor',
  },
  'core.option-as-meta.toggle': {
    title: 'Option as Meta',
    scope: 'none',
    when: 'platform == macos',
    menu: 'view-option-as-meta',
  },
  'core.send-ask.toggle': {
    title: 'Ask Before Sending Keys',
    scope: 'none',
    menu: 'view-send-ask',
    input: true,
  },
  'core.notify.toggle': {
    title: 'Notify When a Pane Needs You',
    scope: 'none',
    menu: 'view-notify',
  },
  'core.transparency.toggle': {
    title: 'Enable Window Transparency',
    scope: 'none',
    when: 'desktop && platform == macos',
    menu: 'view-transparency',
  },
  'core.sidebar.left.toggle': { title: 'Toggle Tree Sidebar', scope: 'none' },
  'core.sidebar.right.toggle': { title: 'Toggle Terminal Sidebar', scope: 'none' },
  'core.sidebar.left.show-panel': {
    title: 'Show Left Sidebar Panel',
    scope: 'none',
    args: { id: 'string' },
  },
  'core.sidebar.right.show-panel': {
    title: 'Show Right Sidebar Panel',
    scope: 'none',
    args: { id: 'string' },
  },
  'core.keys.toggle': { title: 'Show Keys', scope: 'none' },
  // The phone's key row: each presses through the keyboard path, so the
  // prefix, the bindings and copy mode see a typed key.
  'core.keys.send': { title: 'Press Key', scope: 'none', args: { key: 'string' } },
  'core.keys.latch': { title: 'Latch Modifier', scope: 'none', args: { modifier: 'string' } },
  'core.keys.prefix': { title: 'Press Prefix', scope: 'none' },
  'core.keys.keyboard': { title: 'Toggle Keyboard', scope: 'none' },
  'core.keys.dictate': { title: 'Dictate', scope: 'none' },
  'core.menus.hide': {
    title: 'Hide Menu Entry',
    scope: 'none',
    menu: 'hide-*',
    args: { id: 'string' },
  },
  'core.menus.reset': { title: 'Reset Menus', scope: 'none', menu: 'menus-reset' },
  'core.customize.toggle': {
    title: 'Customize…',
    scope: 'none',
    menu: 'view-customize',
  },

  // Debug
  'core.trace.toggle': {
    title: 'Enable Traces',
    scope: 'none',
    menu: 'trace-enabled',
    args: { enabled: 'boolean' },
  },
  'core.trace.level': {
    title: 'Trace Level',
    scope: 'none',
    menu: 'trace-level',
    args: { level: 'string' },
  },
  'core.trace.open': {
    title: 'Open trace.ndjson',
    icon: 'file',
    scope: 'none',
    when: 'desktop',
    menu: 'trace-open',
  },
  'core.trace.copy': {
    title: 'Copy Trace…',
    icon: 'copy',
    scope: 'none',
    menu: 'trace-copy-share',
  },
  'core.trace.copy-path': {
    title: 'Copy trace.ndjson Path',
    icon: 'copy',
    scope: 'none',
    menu: 'trace-copy-path',
  },
  'core.debug.copy-report': {
    title: 'Copy Bug Report Snippet',
    icon: 'copy',
    scope: 'none',
    menu: 'debug-copy-report',
  },
  'core.debug.copy-state': {
    title: 'Copy App State',
    icon: 'copy',
    scope: 'none',
    menu: 'debug-copy-state',
  },

  // The app and its OS windows
  'core.app.restart': {
    title: 'Restart App',
    icon: 'restart',
    scope: 'none',
    when: 'desktop',
    menu: 'restart-app',
    destructive: true,
  },
  'core.app.quit': {
    title: 'Quit',
    icon: 'quit',
    scope: 'none',
    when: 'desktop && platform != macos',
    menu: 'quit',
    destructive: true,
  },
  'core.window.new': {
    title: 'New Window',
    icon: 'new',
    scope: 'none',
    when: 'desktop',
    menu: 'window-new',
  },
  'core.window.style': {
    title: 'Window Style',
    scope: 'none',
    when: 'desktop',
    menu: 'window-style-*',
    args: { slug: 'string' },
  },
  // Not the predefined item: its Cmd+W is the pane's (`appShortcuts.ts`).
  'core.window.close': {
    title: 'Close Window',
    icon: 'close',
    scope: 'none',
    when: 'desktop',
    menu: 'window-close',
    destructive: true,
  },
  'core.window.focus': {
    title: 'Focus Window',
    scope: 'none',
    when: 'desktop',
    menu: 'window-focus-*',
    args: { index: 'number' },
  },

  // Selection
  'core.selection.copy': {
    title: 'Copy',
    icon: 'copy',
    scope: 'selection',
    menu: 'selection-copy',
  },
  'core.selection.send-keys': {
    title: 'Send keys',
    icon: SEND_KEYS_ICON,
    scope: 'selection',
    menu: 'selection-send-keys',
  },
} as const satisfies Record<string, ActionDef>;

export type CoreActionId = keyof typeof CORE_ACTIONS;

/** The actions that run an op of their own; every other one runs through the app machine. */
export type OpActionId = {
  [K in CoreActionId]: (typeof CORE_ACTIONS)[K] extends { op: unknown } ? K : never;
}[CoreActionId];

export const CORE_ACTION_IDS = Object.keys(CORE_ACTIONS) as CoreActionId[];

export function isCoreActionId(id: string): id is CoreActionId {
  return Object.prototype.hasOwnProperty.call(CORE_ACTIONS, id);
}

export function actionDef(id: CoreActionId): ActionDef {
  return CORE_ACTIONS[id];
}

/** The id a plugin's action is known by: `<plugin>.<id>`. */
export const pluginActionId = (plugin: string, action: string): string => `${plugin}.${action}`;

/** Whether a menu item id is one the action's `menu` names (its pattern, for a family). */
export function menuIdMatches(pattern: string, itemId: string): boolean {
  return pattern.endsWith('*') ? itemId.startsWith(pattern.slice(0, -1)) : itemId === pattern;
}
