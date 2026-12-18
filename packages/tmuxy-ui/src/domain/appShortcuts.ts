/**
 * The app's own shortcuts: the keys a terminal app answers itself (new tab,
 * close, split, the OS window), one row per registry action, with the chord
 * it takes on a Mac and the one it takes on Linux. The keyboard actor runs
 * the row's action (`appShortcutFor`), and the menus show the same chord:
 * the in-app menu as the item's hint (`appShortcutMenuHint`), the native
 * ones as its accelerator (`appShortcutAccelerator`).
 *
 * On a Mac a shortcut is Cmd plus a key, which a terminal program never
 * reads. On Linux it is Ctrl+Shift plus the same key, the convention of
 * Linux terminals: a plain Ctrl+<key> belongs to the program in the pane,
 * and Ctrl+Shift+<letter> reaches tmux as the same Ctrl+<letter>, so taking
 * it costs a program nothing it could tell apart. Where the Mac adds Shift or
 * Option to a Cmd chord, Linux adds Alt to its Ctrl+Shift one. A chord a
 * tmux root binding already holds (the user's `tmuxy.conf`, a plugin's
 * `[[keys]]`) is left to that binding: the actor checks before it runs one.
 */

import type { CoreActionId } from './actions/registry';

/** One chord: its modifier on top of the platform's own (Cmd, or Ctrl+Shift), and the key. */
export interface Chord {
  readonly shift?: boolean;
  readonly alt?: boolean;
  /** The key as written on it: a letter, a digit, `]`, `[`, `,`, `=` or `-`. */
  readonly key: string;
}

/** The platforms whose browsers keep the chord: it never reaches the web app there. */
export interface BrowserKeeps {
  readonly mac?: boolean;
  readonly linux?: boolean;
}

export interface AppShortcut {
  readonly action: CoreActionId;
  readonly mac?: Chord;
  readonly linux?: Chord;
  readonly browserKeeps?: BrowserKeeps;
}

const BOTH: BrowserKeeps = { mac: true, linux: true };
const MAC_ONLY: BrowserKeeps = { mac: true };

/**
 * Every app shortcut. Cmd+1…9 (the OS windows), Cmd+K (the palette), Cmd+C
 * and Cmd+V keep their own handlers; Cmd+Q, Cmd+H and Cmd+M are the OS's.
 */
export const APP_SHORTCUTS: readonly AppShortcut[] = [
  { action: 'core.tab.new', mac: { key: 'T' }, linux: { key: 'T' }, browserKeeps: BOTH },
  // The pane in front, or its tab with it when it is the tab's last, as
  // Terminal and iTerm2 close; a busy pane is asked about first.
  { action: 'core.pane.close', mac: { key: 'W' }, linux: { key: 'W' }, browserKeeps: BOTH },
  { action: 'core.tab.close', mac: { alt: true, key: 'W' }, linux: { alt: true, key: 'W' } },
  { action: 'core.window.new', mac: { key: 'N' }, linux: { key: 'N' }, browserKeeps: BOTH },
  // Cmd+Shift+W closes the OS window on a Mac; Ctrl+Shift+W is the pane's on
  // Linux, where terminals close their window on Ctrl+Shift+Q.
  {
    action: 'core.window.close',
    mac: { shift: true, key: 'W' },
    linux: { key: 'Q' },
    browserKeeps: BOTH,
  },
  { action: 'core.pane.split-right', mac: { key: 'D' }, linux: { key: 'D' }, browserKeeps: BOTH },
  {
    action: 'core.pane.split-below',
    mac: { shift: true, key: 'D' },
    linux: { alt: true, key: 'D' },
    browserKeeps: MAC_ONLY,
  },
  {
    action: 'core.tab.next',
    mac: { shift: true, key: ']' },
    linux: { key: ']' },
    browserKeeps: MAC_ONLY,
  },
  {
    action: 'core.tab.previous',
    mac: { shift: true, key: '[' },
    linux: { key: '[' },
    browserKeeps: MAC_ONLY,
  },
  // Linux has no second chord on the brackets; Ctrl+H/J/K/L and Ctrl+arrows
  // already move between panes there.
  { action: 'core.pane.next', mac: { key: ']' }, browserKeeps: MAC_ONLY },
  { action: 'core.pane.previous', mac: { key: '[' }, browserKeeps: MAC_ONLY },
  { action: 'core.customize.toggle', mac: { key: ',' }, linux: { key: ',' } },
];

/** The text-size keys: plain Ctrl on Linux too, as its terminals have them. Ctrl+0 is Show All Tabs there. */
const FONT_SHORTCUTS: ReadonlyArray<{
  action: CoreActionId;
  mac?: string;
  linux?: string;
  keys: readonly string[];
}> = [
  { action: 'core.font.bigger', mac: 'Cmd+=', linux: 'Ctrl+=', keys: ['=', '+'] },
  { action: 'core.font.smaller', mac: 'Cmd+-', linux: 'Ctrl+-', keys: ['-'] },
  { action: 'core.font.reset', mac: 'Cmd+0', keys: ['0'] },
];

const KEY_CODES: Record<string, string> = {
  ']': 'BracketRight',
  '[': 'BracketLeft',
  ',': 'Comma',
};

type ChordEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey' | 'getModifierState'
>;

type ChordKeyEvent = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey'> & {
  readonly code?: string;
  readonly getModifierState?: (key: string) => boolean;
};

/**
 * The key of a Ctrl or Cmd chord: the character the user's layout types when
 * it is ASCII (AZERTY's A is its own), else the Latin letter of the key's
 * place (Ctrl with a Russian layout's С is Ctrl+C). A letter is lower case
 * unless Shift is held, so Caps Lock does not change the chord. Any other
 * keydown, and one with AltGr, which types text, keeps its `key`.
 */
export function chordKey(event: ChordKeyEvent): string {
  const { key } = event;
  if (!(event.ctrlKey || event.metaKey) || event.getModifierState?.('AltGraph')) return key;
  if (Array.from(key).length !== 1) return key;
  const place = /^Key([A-Z])$/.exec(event.code ?? '');
  const letter = key.codePointAt(0)! < 0x80 || !place ? key : place[1];
  return event.shiftKey ? letter : letter.toLowerCase();
}

/**
 * Whether the keydown is the chord's key: a letter as `chordKey` reads it
 * (by the user's layout, or by its place on one with no Latin letters); the
 * punctuation by its place, which Shift does not move.
 */
function isKey(event: ChordEvent, key: string): boolean {
  if (/^[A-Z]$/.test(key)) return chordKey(event).toUpperCase() === key;
  const code = KEY_CODES[key];
  return code !== undefined && event.code === code;
}

/** The platform's own modifier is held: bare Cmd on a Mac, Ctrl+Shift on Linux. */
function holdsBase(event: ChordEvent, mac: boolean): boolean {
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && event.shiftKey && !event.metaKey;
}

/** The chord's extra modifiers are the ones held: Alt, and on a Mac Shift. */
function holdsExtra(event: ChordEvent, chord: Chord, mac: boolean): boolean {
  if (Boolean(chord.alt) !== event.altKey) return false;
  return !mac || Boolean(chord.shift) === event.shiftKey;
}

function tableShortcutFor(event: ChordEvent, mac: boolean): CoreActionId | null {
  if (!holdsBase(event, mac)) return null;
  const match = APP_SHORTCUTS.find((shortcut) => {
    const chord = mac ? shortcut.mac : shortcut.linux;
    return chord !== undefined && holdsExtra(event, chord, mac) && isKey(event, chord.key);
  });
  return match?.action ?? null;
}

function fontShortcutFor(event: ChordEvent, mac: boolean): CoreActionId | null {
  const held = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!held || event.altKey) return null;
  const match = FONT_SHORTCUTS.find(
    (font) => (mac ? font.mac : font.linux) && font.keys.includes(event.key),
  );
  return match?.action ?? null;
}

/** The registry action the keydown is the shortcut of, on this platform; null for any other key. */
export function appShortcutFor(event: ChordEvent, mac: boolean): CoreActionId | null {
  // AltGr reads as Ctrl+Alt on Linux: what it types is text, not a chord.
  if (event.getModifierState?.('AltGraph')) return null;
  return tableShortcutFor(event, mac) ?? fontShortcutFor(event, mac);
}

/** The chord written as a native accelerator: `Cmd+Shift+]`, `Ctrl+Shift+Alt+D`. */
function acceleratorOf(chord: Chord, mac: boolean): string {
  const parts = mac ? ['Cmd'] : ['Ctrl', 'Shift'];
  if (chord.alt) parts.push('Alt');
  if (mac && chord.shift) parts.push('Shift');
  parts.push(chord.key);
  return parts.join('+');
}

/** The native menu accelerator of an action's shortcut on this platform, if it has one. */
export function appShortcutAccelerator(action: string, mac: boolean): string | undefined {
  const shortcut = APP_SHORTCUTS.find((s) => s.action === action);
  const chord = shortcut && (mac ? shortcut.mac : shortcut.linux);
  if (chord) return acceleratorOf(chord, mac);
  const font = FONT_SHORTCUTS.find((s) => s.action === action);
  return font ? (mac ? font.mac : font.linux) : undefined;
}

/** The same chord as a key hint, in the bindings' lower case: `cmd+t`, `ctrl+shift+t`. */
export function appShortcutHint(action: string, mac: boolean): string | undefined {
  return appShortcutAccelerator(action, mac)?.toLowerCase();
}

/** What Shift makes of the punctuation the chords use, on the layout they are named by. */
const SHIFTED_KEYS: Record<string, string> = { ']': '}', '[': '{', ',': '<' };

/** The name tmux would give the accelerator's keydown (`C-t`, `C-M-d`, `M-}`). */
function tmuxKeyOfAccelerator(accelerator: string): string {
  const parts = accelerator.split('+');
  const key = parts.pop() ?? '';
  const modifiers = [
    parts.includes('Ctrl') ? 'C' : '',
    parts.includes('Alt') || parts.includes('Cmd') ? 'M' : '',
  ].filter(Boolean);
  const typed = parts.includes('Shift') ? (SHIFTED_KEYS[key] ?? key) : key;
  return [...modifiers, typed.toLowerCase()].join('-');
}

/** The web app is run by a browser that keeps the chord to itself. */
function keptByBrowser(action: string, mac: boolean): boolean {
  // The text-size keys zoom the browser's page.
  if (FONT_SHORTCUTS.some((s) => s.action === action)) return true;
  const kept = APP_SHORTCUTS.find((s) => s.action === action)?.browserKeeps;
  return Boolean(mac ? kept?.mac : kept?.linux);
}

/**
 * The chord a menu item names for its action: its app shortcut, where that
 * key runs it. Undefined where the browser keeps the chord or a root binding
 * holds it, which leaves the item the key tmux binds.
 */
export function appShortcutMenuHint(
  action: string,
  host: { readonly isMac: boolean; readonly isTauri: boolean },
  rootKeys: ReadonlySet<string>,
): string | undefined {
  const accelerator = appShortcutAccelerator(action, host.isMac);
  if (!accelerator) return undefined;
  if (!host.isTauri && keptByBrowser(action, host.isMac)) return undefined;
  if (rootKeys.has(tmuxKeyOfAccelerator(accelerator))) return undefined;
  return accelerator.toLowerCase();
}
