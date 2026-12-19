/**
 * On a Mac, Option is a level of the layout: Option+Q is `@` on Turkish-Q,
 * Option+7 is `|` on German. The keydown carries that character with altKey
 * set, the same flags as an Alt chord; what tells them apart is that the
 * character is not the key's own. Off a Mac, Alt+Shift+2 is `@` and the
 * chord M-@.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { lastSendCommand, pressKey, spawnKeyboardActor } from './keyboardHarness';

afterEach(() => vi.restoreAllMocks());

const MAC = 'MacIntel';
const LINUX = 'Linux x86_64';
const WINDOWS = 'Win32';

/** What one keydown sends to pane %3 on `platform`, with no bindings of the user's. */
function sent(platform: string, init: KeyboardEventInit): string | undefined {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  const { events } = spawnKeyboardActor(pid('%3'));
  pressKey(init);
  return lastSendCommand(events);
}

const typed = (text: string) => `send-keys -t %3 -l -- '${text}'`;
const chord = (name: string) => `send-keys -t %3 ${name}`;

describe('keyboardActor: Option on a Mac types the character its layout puts there', () => {
  it.each([
    ['Turkish-Q Option+Q', MAC, { key: '@', code: 'KeyQ', altKey: true }, typed('@')],
    ['German Option+7', MAC, { key: '|', code: 'Digit7', altKey: true }, typed('|')],
    ['German Option+5', MAC, { key: '[', code: 'Digit5', altKey: true }, typed('[')],
    ['German Option+6', MAC, { key: ']', code: 'Digit6', altKey: true }, typed(']')],
    ['German Option+8', MAC, { key: '{', code: 'Digit8', altKey: true }, typed('{')],
    ['German Option+9', MAC, { key: '}', code: 'Digit9', altKey: true }, typed('}')],
    ['German Option+L', MAC, { key: '@', code: 'KeyL', altKey: true }, typed('@')],
    [
      'German Option+Shift+7',
      MAC,
      { key: '\\', code: 'Digit7', altKey: true, shiftKey: true },
      typed('\\'),
    ],
    [
      'ISO Mac Option+IntlBackslash (@)',
      MAC,
      { key: '@', code: 'IntlBackslash', altKey: true },
      typed('@'),
    ],
    [
      'ISO Mac Option+IntlBackslash (\\)',
      MAC,
      { key: '\\', code: 'IntlBackslash', altKey: true },
      typed('\\'),
    ],
    [
      'ISO Mac Option+IntlBackslash (|)',
      MAC,
      { key: '|', code: 'IntlBackslash', altKey: true },
      typed('|'),
    ],
    [
      'ISO Mac Option+IntlBackslash (~)',
      MAC,
      { key: '~', code: 'IntlBackslash', altKey: true },
      typed('~'),
    ],
    ['JIS Mac Option+IntlYen (\\)', MAC, { key: '\\', code: 'IntlYen', altKey: true }, typed('\\')],
    [
      'ISO/JIS Mac Option+IntlRo (\\)',
      MAC,
      { key: '\\', code: 'IntlRo', altKey: true },
      typed('\\'),
    ],
    [
      'Ctrl+Option+IntlBackslash on Mac stays chord',
      MAC,
      { key: '|', code: 'IntlBackslash', ctrlKey: true, altKey: true },
      chord('C-M-|'),
    ],
    [
      'Alt+IntlBackslash on Linux stays chord',
      LINUX,
      { key: '|', code: 'IntlBackslash', altKey: true },
      chord('M-|'),
    ],
    ['US Option+F', MAC, { key: 'ƒ', code: 'KeyF', altKey: true }, typed('ƒ')],
    [
      "Option+Q that types the key's own q",
      MAC,
      { key: 'q', code: 'KeyQ', altKey: true },
      chord('M-q'),
    ],
    [
      "Option+Shift+Q that types the key's own Q",
      MAC,
      { key: 'Q', code: 'KeyQ', altKey: true, shiftKey: true },
      chord('M-Q'),
    ],
    ['US Option+H (˙)', MAC, { key: '˙', code: 'KeyH', altKey: true }, chord('M-h')],
    ['US Option+L (¬)', MAC, { key: '¬', code: 'KeyL', altKey: true }, chord('M-l')],
    [
      'Ctrl+Option+Q on Turkish-Q',
      MAC,
      { key: '@', code: 'KeyQ', ctrlKey: true, altKey: true },
      chord('C-M-@'),
    ],
    [
      'Cmd+Option+Q on Turkish-Q',
      MAC,
      { key: '@', code: 'KeyQ', metaKey: true, altKey: true },
      chord('M-@'),
    ],
    ['US Option+E, a dead key', MAC, { key: 'Dead', code: 'KeyE', altKey: true }, undefined],
    [
      'US Alt+Shift+2 on Linux',
      LINUX,
      { key: '@', code: 'Digit2', altKey: true, shiftKey: true },
      chord('M-@'),
    ],
    [
      'German AltGr+Q on Windows',
      WINDOWS,
      { key: '@', code: 'KeyQ', ctrlKey: true, altKey: true, modifierAltGraph: true },
      typed('@'),
    ],
  ])('%s', (_name, platform, init, expected) => {
    expect(sent(platform, init as KeyboardEventInit)).toBe(expected);
  });

  it('types @ from Option+Q on Turkish-Q even with M-@ bound in the root table', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(MAC);
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-b',
        tables: {},
        prefix_bindings: [],
        root_bindings: [{ key: 'M-@', command: 'next-window' }],
      },
    });
    pressKey({ key: '@', code: 'KeyQ', altKey: true });
    expect(lastSendCommand(events)).toBe(typed('@'));
  });

  it('types @ from AltGr+Q on Windows even with C-M-@ bound in the root table', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(WINDOWS);
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-b',
        tables: {},
        prefix_bindings: [],
        root_bindings: [{ key: 'C-M-@', command: 'next-window' }],
      },
    });
    pressKey({
      key: '@',
      code: 'KeyQ',
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    } as KeyboardEventInit);
    expect(lastSendCommand(events)).toBe(typed('@'));
  });
});
