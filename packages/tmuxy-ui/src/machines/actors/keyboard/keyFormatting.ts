import { getMobileInput } from '../../../infra/dom/mobileKeyboard';
import { isMacPlatform } from '../../../infra/platform';
import { chordKey } from '../../../domain/appShortcuts';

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
 * tmux's, and any other key as the character it typed. Shift is not read:
 * the browser has already applied it to `key`, and on many layouts it is how
 * a digit or a plain mark is typed (AZERTY's `5`, QWERTZ's `;`).
 */
export function bindingKeyOf(event: KeyboardEvent): string {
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

/** What each punctuation key types with no modifier on a US layout, by its `code`. */
const US_PUNCTUATION: Record<string, string> = {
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

/** What each digit or punctuation key types with Shift on a US layout, by its `code`. */
const US_SHIFTED: Record<string, string> = {
  Digit1: '!',
  Digit2: '@',
  Digit3: '#',
  Digit4: '$',
  Digit5: '%',
  Digit6: '^',
  Digit7: '&',
  Digit8: '*',
  Digit9: '(',
  Digit0: ')',
  Minus: '_',
  Equal: '+',
  BracketLeft: '{',
  BracketRight: '}',
  Backslash: '|',
  Semicolon: ':',
  Quote: '"',
  Backquote: '~',
  Comma: '<',
  Period: '>',
  Slash: '?',
};

/**
 * Physical keys that exist only on ISO and JIS keyboards and have no US ANSI
 * equivalent. On a Mac, Option on these keys produces a layout character
 * (for example `@`, `\`, `|`, `~` on `IntlBackslash`, or `\` on `IntlYen`).
 */
const ISO_EXTRA_KEYS = new Set(['IntlBackslash', 'IntlRo', 'IntlYen']);

/** What the key at `code` types with no modifier on a US layout: `KeyQ` q, `Digit7` 7. */
function usCharOf(code: string): string | undefined {
  const place = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  if (place) return (place[1] ?? place[2]).toLowerCase();
  return US_PUNCTUATION[code];
}

/**
 * The base character a physical key represents when macOS Option is treated
 * as Meta (`@tmuxy-option-as-meta on`): letters, digits, punctuation (with
 * Shift applied) and Space (Option+Space produces U+00A0 on macOS).
 */
function macOptionAsMetaKey(event: KeyboardEvent): string | undefined {
  if (event.code === 'Space') return ' ';
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter) return event.shiftKey ? letter[1] : letter[1].toLowerCase();
  const digit = /^Digit([0-9])$/.exec(event.code);
  if (digit) return event.shiftKey ? US_SHIFTED[event.code] : digit[1];
  if (Object.prototype.hasOwnProperty.call(US_PUNCTUATION, event.code)) {
    return event.shiftKey ? US_SHIFTED[event.code] : US_PUNCTUATION[event.code];
  }
  return undefined;
}

/**
 * True when this keydown on macOS is an Option-as-Meta chord (`optionAsMeta`
 * enabled, Option held without Cmd, and a physical letter/digit/punctuation/
 * Space key — including macOS Option dead keys such as Option+e/u/n/i/`).
 */
export function isOptionAsMetaChord(event: KeyboardEvent, optionAsMeta = false): boolean {
  if (!optionAsMeta || !event.altKey || event.metaKey || !isMacPlatform()) return false;
  return macOptionAsMetaKey(event) !== undefined;
}

/**
 * Whether a Mac's Option typed this character. Option is a level of the
 * layout there: Option+Q is `@` on Turkish-Q, Option+7 is `|` on German, and
 * the keydown carries that character with altKey set, the flags of an Alt
 * chord. A character that is not the key's own was typed; the key's own
 * character under Option is the Meta chord. The browser does not say what a
 * key types on the user's layout, so the key's own character is the one a
 * US layout has in its place. Off a Mac, Alt+Shift+2 is `@` and M-@.
 */
function isMacOptionText(event: KeyboardEvent, optionAsMeta = false): boolean {
  if (optionAsMeta) return false;
  if (!event.altKey || event.ctrlKey || event.metaKey || !isMacPlatform()) return false;
  if (charCount(event.key) !== 1 || MACOS_OPTION_KEY_MAP[event.key]) return false;
  if (event.key.codePointAt(0)! > 0x7f) return true;
  if (ISO_EXTRA_KEYS.has(event.code)) return true;
  const own = usCharOf(event.code);
  return own !== undefined && event.key.toLowerCase() !== own;
}

/**
 * True when the keydown carries literal text the user typed, rather than a
 * chord to be forwarded as a tmux key name.
 */
export function isTextKey(event: KeyboardEvent, optionAsMeta = false): boolean {
  if (isOptionAsMetaChord(event, optionAsMeta)) return false;
  if (charCount(event.key) !== 1) return false;
  if (MACOS_OPTION_KEY_MAP[event.key]) return false;
  if (event.getModifierState?.('AltGraph')) return true;
  if (event.ctrlKey || event.metaKey) return false;
  if (event.altKey) return event.key.codePointAt(0)! > 0x7f || isMacOptionText(event, optionAsMeta);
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

export function formatTmuxKey(event: KeyboardEvent, optionAsMeta = false): string {
  // The bindings see what Option or AltGr typed as that character, as tmux
  // does in a native terminal: `@`, not M-@ or C-M-@.
  if (isMacOptionText(event, optionAsMeta)) return event.key;
  if (event.getModifierState?.('AltGraph') && charCount(event.key) === 1) return event.key;
  if (isOptionAsMetaChord(event, optionAsMeta)) {
    const base = macOptionAsMetaKey(event)!;
    const optionModifiers = event.ctrlKey ? ['C', 'M'] : ['M'];
    const mapped = KEY_MAP[base];
    if (mapped) {
      return `${optionModifiers.join('-')}-${mapped}`;
    }
    const named = event.ctrlKey ? base.toLowerCase() : base;
    return `${optionModifiers.join('-')}-${named}`;
  }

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

  const key = chordKey(event);
  const mapped = KEY_MAP[key];
  if (mapped) {
    return modifiers.length > 0 ? `${modifiers.join('-')}-${mapped}` : mapped;
  } else if (key.length === 1) {
    // Ctrl+P and Ctrl+Shift+P are one control character (Cmd's chords
    // follow it); with Alt alone `M-H` is a key of its own, apart from `M-h`.
    const named = event.ctrlKey || event.metaKey ? key.toLowerCase() : key;
    return modifiers.length > 0 ? `${modifiers.join('-')}-${named}` : key;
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
 * as `chordKey` reads it, so it is the K of the user's own layout, or the
 * key in its place on a layout with no Latin letters.
 */
export function isPaletteChord(
  event: Parameters<typeof chordKey>[0] & Pick<KeyboardEvent, 'altKey'>,
  mac: boolean = isMacPlatform(),
): boolean {
  if (event.altKey || chordKey(event).toLowerCase() !== 'k') return false;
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
