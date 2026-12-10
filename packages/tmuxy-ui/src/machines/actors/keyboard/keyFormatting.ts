import { getMobileInput } from '../../../infra/dom/mobileKeyboard';
import { isMacPlatform } from '../../../infra/platform';

export const KEY_MAP: Record<string, string> = {
  Enter: 'Enter',
  Backspace: 'BSpace',
  Delete: 'DC',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Tab: 'Tab',
  Escape: 'Escape',
  Home: 'Home',
  End: 'End',
  PageUp: 'PPage',
  PageDown: 'NPage',
  Insert: 'IC',
  ' ': 'Space',
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  F4: 'F4',
  F5: 'F5',
  F6: 'F6',
  F7: 'F7',
  F8: 'F8',
  F9: 'F9',
  F10: 'F10',
  F11: 'F11',
  F12: 'F12',
};

/**
 * The tmux name a key is bound under in a key table: DOM names mapped to
 * tmux's, and a shifted character as the character — automation (and some
 * browsers) report Shift+' as `'` with shiftKey set rather than as `"`.
 */
export function bindingKeyOf(event: KeyboardEvent): string {
  const SHIFTED: Record<string, string> = {
    "'": '"', // Shift+' = " (horizontal split)
    '5': '%', // Shift+5 = % (vertical split)
    '7': '&', // Shift+7 = & (kill window)
    '1': '!', // Shift+1 = ! (break pane)
    '[': '{', // Shift+[ = { (swap pane up)
    ']': '}', // Shift+] = } (swap pane down)
    '/': '?', // Shift+/ = ? (the keys view)
    ';': ':', // Shift+; = : (command prompt)
    ',': '<', // Shift+, = < (swap left)
    '.': '>', // Shift+. = > (swap right)
    '\\': '|', // Shift+\ = | (split right)
  };
  if (event.shiftKey && SHIFTED[event.key]) return SHIFTED[event.key];
  return KEY_MAP[event.key] ?? event.key;
}

/**
 * macOS Option+key produces special Unicode characters instead of altKey=true.
 * This maps those characters back to their base keys for tmux M- notation.
 */
export const MACOS_OPTION_KEY_MAP: Record<string, string> = {
  '˙': 'h', // Option+H
  '∆': 'j', // Option+J
  '˚': 'k', // Option+K
  '¬': 'l', // Option+L
};

function charCount(s: string): number {
  return Array.from(s).length;
}

/** The character a punctuation key's `code` names, unshifted, on a US layout. */
const PUNCTUATION_CODE: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
};

/** The character the physical key `code` names (KeyQ → q, Digit2 → 2), if any. */
function baseCharOf(code: string): string | undefined {
  const match = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  if (match) return (match[1] ?? match[2]).toLowerCase();
  return PUNCTUATION_CODE[code];
}

/**
 * macOS Option as the layout's compose level: Option+Q is `@` on Turkish-Q,
 * Option+7 is `|` on German. The keydown carries that character with altKey
 * set, the same flags as an Alt chord; what tells them apart is that the
 * character is not the one printed on the physical key. Elsewhere Alt+Shift+2
 * is `@` too, and there it is the chord M-@, so this holds on a Mac only.
 */
function isOptionComposed(event: KeyboardEvent): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey || charCount(event.key) !== 1) return false;
  if (MACOS_OPTION_KEY_MAP[event.key]) return false;
  if (event.key.codePointAt(0)! > 0x7f) return true;
  if (!isMacPlatform()) return false;
  const base = baseCharOf(event.code);
  return base !== undefined && event.key.toLowerCase() !== base;
}

/**
 * True when the keydown carries literal text the user typed, rather than a
 * chord to be forwarded as a tmux key name.
 */
export function isTextKey(event: KeyboardEvent): boolean {
  if (charCount(event.key) !== 1) return false;
  if (MACOS_OPTION_KEY_MAP[event.key]) return false;
  if (event.getModifierState?.('AltGraph')) return true;
  if (event.ctrlKey || event.metaKey) return false;
  if (event.altKey) return isOptionComposed(event);
  return true;
}

/**
 * The keydown as every reader should see it. WebKitGTK reports keys GDK has a
 * name for but WebKit does not (Shift+Tab is ISO_Left_Tab) as
 * `key: "Unidentified"`; for a key whose `code` is also its DOM name (Tab,
 * Enter, Home, ArrowUp, F5…) the code stands in as the key. Any other event
 * is returned as it came.
 */
export function withKeyName(event: KeyboardEvent): KeyboardEvent {
  if (event.key !== 'Unidentified' || !Object.prototype.hasOwnProperty.call(KEY_MAP, event.code))
    return event;
  return new Proxy(event, {
    get(target, prop) {
      if (prop === 'key') return target.code;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function formatTmuxKey(event: KeyboardEvent): string {
  if (isOptionComposed(event)) return event.key;
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push('C');
  if (event.altKey || event.metaKey) modifiers.push('M');
  if (event.shiftKey && event.key.length > 1) modifiers.push('S');

  const macosKey = MACOS_OPTION_KEY_MAP[event.key];
  if (macosKey) {
    return `M-${macosKey}`;
  }

  if (event.key === 'Tab' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    return 'BTab';
  }

  const mapped = KEY_MAP[event.key];
  if (mapped) {
    return modifiers.length > 0 ? `${modifiers.join('-')}-${mapped}` : mapped;
  } else if (event.key.length === 1) {
    return modifiers.length > 0 ? `${modifiers.join('-')}-${event.key.toLowerCase()}` : event.key;
  }
  return '';
}

/** The DOM key a tmux key name stands for: `formatTmuxKey`'s map, inverted. */
const DOM_KEY_OF: Record<string, string> = Object.fromEntries(
  Object.entries(KEY_MAP).map(([dom, tmux]) => [tmux, dom]),
);

/**
 * The keydown that `formatTmuxKey` would name `name` — the prefix key from
 * the bindings (`C-a`, `M-Space`, `F12`), pressed from the phone's key row as
 * though typed. Null for a name no keydown produces.
 */
export function keyEventInitOf(name: string): KeyboardEventInit | null {
  const init = { ctrlKey: false, altKey: false, shiftKey: false };
  let rest = name;
  while (
    rest.length > 2 &&
    rest[1] === '-' &&
    (rest[0] === 'C' || rest[0] === 'M' || rest[0] === 'S')
  ) {
    if (rest[0] === 'C') init.ctrlKey = true;
    else if (rest[0] === 'M') init.altKey = true;
    else init.shiftKey = true;
    rest = rest.slice(2);
  }
  if (rest === 'BTab') return { ...init, key: 'Tab', shiftKey: true };
  const key = DOM_KEY_OF[rest] ?? rest;
  if (key.length !== 1 && !DOM_KEY_OF[rest]) return null;
  return { ...init, key };
}

/**
 * The modifier shape the app's own window/selection shortcuts wear: bare Cmd on
 * a Mac, Ctrl+Shift elsewhere.
 */
export function windowShortcut(event: KeyboardEvent): boolean {
  if (event.altKey) return false;
  if (event.metaKey) return !event.ctrlKey && !event.shiftKey;
  return event.ctrlKey && event.shiftKey;
}

/**
 * The command palette's chord: Cmd+K on a Mac, Ctrl+Shift+K elsewhere. Read
 * from the key, not its position, so it is the K of the user's own layout.
 */
export function isPaletteChord(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>,
  mac: boolean = isMacPlatform(),
): boolean {
  if (event.altKey || event.key.toLowerCase() !== 'k') return false;
  return mac
    ? event.metaKey && !event.ctrlKey && !event.shiftKey
    : event.ctrlKey && event.shiftKey && !event.metaKey;
}

/**
 * A key that only changes what the NEXT key means.
 */
export function isModifierOnlyKey(key: string): boolean {
  return (
    key === 'Shift' ||
    key === 'Control' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'CapsLock' ||
    key === 'AltGraph' ||
    key === 'Dead'
  );
}

export function isRealFormControl(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return (
    element !== null &&
    (element.tagName === 'TEXTAREA' ||
      element.tagName === 'INPUT' ||
      element.tagName === 'SELECT') &&
    element !== getMobileInput()
  );
}
