/**
 * Declarative corpus of real browser KeyboardEvent shapes across platforms and
 * keyboard layouts (US ANSI, German QWERTZ, Turkish-Q, French AZERTY, Russian
 * Cyrillic, ISO/JIS extra keys, numpad, dead keys, IME, non-BMP).
 *
 * Every row runs through both the pure classification/formatting helpers
 * (`isTextKey`, `formatTmuxKey`, `bindingKeyOf`, `appShortcutFor`) and the full
 * `keyboardActor` so helper decisions and runtime dispatch stay aligned.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreActionId } from '../../../../domain/actions/registry';
import { appShortcutFor } from '../../../../domain/appShortcuts';
import { pid } from '../../../../test/wire';
import { sendCommands, spawnKeyboardActor } from '../../__tests__/keyboardHarness';
import { bindingKeyOf, formatTmuxKey, isTextKey, withKeyName } from '../keyFormatting';

afterEach(() => vi.restoreAllMocks());

const MAC = 'MacIntel';
const LINUX = 'Linux x86_64';
const WIN = 'Win32';

type Platform = typeof MAC | typeof LINUX | typeof WIN;
type KeyInit = KeyboardEventInit & { modifierAltGraph?: boolean };

type ActorExpectation =
  | { kind: 'text'; text: string }
  | { kind: 'key'; command: string }
  | { kind: 'event'; type: string; match?: Record<string, unknown> }
  | { kind: 'copy' }
  | { kind: 'passthrough' }
  | { kind: 'suppressed'; prevented?: boolean };

interface MatrixRow {
  readonly label: string;
  readonly platform: Platform;
  readonly init: KeyInit;
  readonly isText: boolean;
  readonly tmuxKey: string;
  readonly bindingKey: string;
  readonly shortcut: CoreActionId | null;
  readonly actor: ActorExpectation;
}

const altGr = (key: string, code: string): KeyInit => ({
  key,
  code,
  ctrlKey: true,
  altKey: true,
  modifierAltGraph: true,
});

const opt = (key: string, code: string, shiftKey = false): KeyInit =>
  shiftKey ? { key, code, altKey: true, shiftKey } : { key, code, altKey: true };

const textRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  tmuxKey = init.key ?? '',
): MatrixRow => ({
  label,
  platform,
  init,
  isText: true,
  tmuxKey,
  bindingKey: init.key ?? '',
  shortcut: null,
  actor: { kind: 'text', text: init.key ?? '' },
});

const keyRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  tmuxKey: string,
  command = `send-keys -t %3 ${tmuxKey}`,
  bindingKey = init.key ?? '',
): MatrixRow => ({
  label,
  platform,
  init,
  isText: false,
  tmuxKey,
  bindingKey,
  shortcut: null,
  actor: { kind: 'key', command },
});

const eventRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  tmuxKey: string,
  type: string,
  opts: { match?: Record<string, unknown>; shortcut?: CoreActionId | null } = {},
): MatrixRow => ({
  label,
  platform,
  init,
  isText: false,
  tmuxKey,
  bindingKey: init.key ?? '',
  shortcut: opts.shortcut ?? null,
  actor: { kind: 'event', type, match: opts.match },
});

const passthroughRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  tmuxKey: string,
): MatrixRow => ({
  label,
  platform,
  init,
  isText: false,
  tmuxKey,
  bindingKey: init.key ?? '',
  shortcut: null,
  actor: { kind: 'passthrough' },
});

const suppressedRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  isText: boolean,
  tmuxKey: string,
): MatrixRow => ({
  label,
  platform,
  init,
  isText,
  tmuxKey,
  bindingKey: init.key ?? '',
  shortcut: null,
  actor: { kind: 'suppressed', prevented: false },
});

const EXT_BSPACE =
  "if-shell -F -t %3 '#{m:Ext*,#{pane_key_mode}}' { send-keys -t %3 C-BSpace } { send-keys -t %3 C-h }";
const EXT_ESCAPE =
  "if-shell -F -t %3 '#{m:Ext*,#{pane_key_mode}}' { send-keys -t %3 C-Escape } { send-keys -t %3 Escape }";

const MATRIX: readonly MatrixRow[] = [
  // US ANSI (Mac + Linux/Windows)
  textRow('US Linux plain letter a', LINUX, { key: 'a', code: 'KeyA' }),
  textRow('US Linux Shift punctuation %', LINUX, { key: '%', code: 'Digit5', shiftKey: true }),
  eventRow(
    'US Linux Ctrl+c copies or interrupts',
    LINUX,
    { key: 'c', code: 'KeyC', ctrlKey: true },
    'C-c',
    'COPY_SELECTION',
    { match: { ctrlKey: true } },
  ),
  eventRow(
    'US Linux Ctrl+a arms prefix',
    LINUX,
    { key: 'a', code: 'KeyA', ctrlKey: true },
    'C-a',
    'PREFIX_MODE_CHANGE',
    { match: { active: true } },
  ),
  {
    label: 'US Linux Ctrl+Shift+C copies selection without sending C-c',
    platform: LINUX,
    init: { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true },
    isText: false,
    tmuxKey: 'C-c',
    bindingKey: 'C',
    shortcut: null,
    actor: { kind: 'copy' },
  },
  passthroughRow(
    'US Linux Ctrl+Shift+V passes through to browser paste',
    LINUX,
    { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true },
    'C-v',
  ),
  eventRow(
    'US Linux Ctrl+Shift+T runs new-tab app shortcut',
    LINUX,
    { key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true },
    'C-t',
    'CREATE_TAB',
    { shortcut: 'core.tab.new' },
  ),
  eventRow(
    'US Mac Cmd+T runs new-tab app shortcut',
    MAC,
    { key: 't', code: 'KeyT', metaKey: true },
    'M-t',
    'CREATE_TAB',
    { shortcut: 'core.tab.new' },
  ),
  keyRow('US Linux Alt+f sends M-f', LINUX, { key: 'f', code: 'KeyF', altKey: true }, 'M-f'),
  keyRow('US Mac Option+f (Meta) sends M-f', MAC, { key: 'f', code: 'KeyF', altKey: true }, 'M-f'),
  textRow('US Mac Option+f composed types ƒ', MAC, { key: 'ƒ', code: 'KeyF', altKey: true }),
  keyRow('US Mac Option+h mapped sends M-h', MAC, { key: '˙', code: 'KeyH', altKey: true }, 'M-h'),
  keyRow(
    'US Linux Alt+Shift+H keeps Shift as M-H',
    LINUX,
    { key: 'H', code: 'KeyH', altKey: true, shiftKey: true },
    'M-H',
  ),
  textRow('US Linux CapsLock plain A types A', LINUX, { key: 'A', code: 'KeyA', shiftKey: false }),
  eventRow(
    'US Linux CapsLock Ctrl+C copies or interrupts',
    LINUX,
    { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: false },
    'C-c',
    'COPY_SELECTION',
    { match: { ctrlKey: true } },
  ),
  passthroughRow(
    'US Linux CapsLock Ctrl+V passes through to browser paste',
    LINUX,
    { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: false },
    'C-v',
  ),
  keyRow(
    'US Linux Ctrl+Backspace branches on extended key mode',
    LINUX,
    { key: 'Backspace', code: 'Backspace', ctrlKey: true },
    'C-BSpace',
    EXT_BSPACE,
    'BSpace',
  ),
  keyRow(
    'US Linux Ctrl+Escape branches on extended key mode',
    LINUX,
    { key: 'Escape', code: 'Escape', ctrlKey: true },
    'C-Escape',
    EXT_ESCAPE,
    'Escape',
  ),
  keyRow(
    'US Linux Shift+Tab sends BTab',
    LINUX,
    { key: 'Tab', code: 'Tab', shiftKey: true },
    'BTab',
    'send-keys -t %3 BTab',
    'Tab',
  ),
  keyRow(
    'WebKitGTK Shift+Tab Unidentified sends BTab',
    LINUX,
    { key: 'Unidentified', code: 'Tab', keyCode: 9, shiftKey: true },
    'BTab',
    'send-keys -t %3 BTab',
    'Tab',
  ),

  // German QWERTZ (Mac Option + Windows/Linux AltGraph)
  textRow('German Mac Option+L -> @', MAC, opt('@', 'KeyL')),
  textRow('German Mac Option+7 -> |', MAC, opt('|', 'Digit7')),
  textRow('German Mac Option+5 -> [', MAC, opt('[', 'Digit5')),
  textRow('German Mac Option+6 -> ]', MAC, opt(']', 'Digit6')),
  textRow('German Mac Option+N -> ~', MAC, opt('~', 'KeyN')),
  textRow('German Mac Option+Shift+7 -> \\', MAC, opt('\\', 'Digit7', true)),
  textRow('German Win AltGr+Q -> @', WIN, altGr('@', 'KeyQ')),
  textRow('German Win AltGr+E -> €', WIN, altGr('€', 'KeyE')),
  textRow('German Linux AltGr+Minus -> \\', LINUX, altGr('\\', 'Minus')),
  textRow('German Linux AltGr+IntlBackslash -> |', LINUX, altGr('|', 'IntlBackslash')),

  // Turkish-Q (Mac Option + Windows AltGraph)
  textRow('Turkish-Q Mac Option+Q -> @', MAC, opt('@', 'KeyQ')),
  textRow('Turkish-Q Mac Option+7 -> {', MAC, opt('{', 'Digit7')),
  textRow('Turkish-Q Mac Option+8 -> [', MAC, opt('[', 'Digit8')),
  textRow('Turkish-Q Mac Option+9 -> ]', MAC, opt(']', 'Digit9')),
  textRow('Turkish-Q Win AltGr+Q -> @', WIN, altGr('@', 'KeyQ')),

  // French AZERTY (unshifted punctuation, shifted digits, Mac Option, AltGraph)
  textRow('AZERTY unshifted Digit1 -> &', LINUX, { key: '&', code: 'Digit1' }),
  textRow('AZERTY unshifted Digit2 -> é', LINUX, { key: 'é', code: 'Digit2' }),
  textRow('AZERTY unshifted Digit3 -> "', LINUX, { key: '"', code: 'Digit3' }),
  textRow('AZERTY shifted Digit1 -> 1', LINUX, { key: '1', code: 'Digit1', shiftKey: true }),
  textRow('AZERTY shifted Digit2 -> 2', LINUX, { key: '2', code: 'Digit2', shiftKey: true }),
  textRow('AZERTY shifted Digit3 -> 3', LINUX, { key: '3', code: 'Digit3', shiftKey: true }),
  eventRow(
    'AZERTY Ctrl+& jumps to tab 1 by key position',
    LINUX,
    { key: '&', code: 'Digit1', ctrlKey: true },
    'C-&',
    'SELECT_TAB_BY_POSITION',
    { match: { position: 1 } },
  ),
  textRow('AZERTY Mac Option+Shift+L -> |', MAC, opt('|', 'KeyL', true)),
  textRow('AZERTY Mac Option+Shift+5 -> [', MAC, opt('[', 'Digit5', true)),
  textRow('AZERTY Linux AltGr+3 -> #', LINUX, altGr('#', 'Digit3')),
  textRow('AZERTY Linux AltGr+4 -> {', LINUX, altGr('{', 'Digit4')),
  textRow('AZERTY Linux AltGr+5 -> [', LINUX, altGr('[', 'Digit5')),
  textRow('AZERTY Linux AltGr+6 -> |', LINUX, altGr('|', 'Digit6')),

  // Russian Cyrillic (plain text, Ctrl/app chords by physical code, bare Alt text)
  textRow('Russian plain Cyrillic ф', LINUX, { key: 'ф', code: 'KeyA' }),
  textRow('Russian plain Cyrillic с', LINUX, { key: 'с', code: 'KeyC' }),
  eventRow(
    'Russian Ctrl+с (KeyC) resolves to C-c',
    LINUX,
    { key: 'с', code: 'KeyC', ctrlKey: true },
    'C-c',
    'COPY_SELECTION',
    { match: { ctrlKey: true } },
  ),
  eventRow(
    'Russian Ctrl+ф (KeyA) resolves to C-a prefix',
    LINUX,
    { key: 'ф', code: 'KeyA', ctrlKey: true },
    'C-a',
    'PREFIX_MODE_CHANGE',
    { match: { active: true } },
  ),
  passthroughRow(
    'Russian Ctrl+м (KeyV) passes through to browser paste',
    LINUX,
    { key: 'м', code: 'KeyV', ctrlKey: true },
    'C-v',
  ),
  passthroughRow(
    'Russian Ctrl+Shift+М (KeyV) passes through to browser paste',
    LINUX,
    { key: 'М', code: 'KeyV', ctrlKey: true, shiftKey: true },
    'C-v',
  ),
  eventRow(
    'Russian Ctrl+Shift+Л (KeyK) opens the command palette',
    LINUX,
    { key: 'Л', code: 'KeyK', ctrlKey: true, shiftKey: true },
    'C-k',
    'TOGGLE_PALETTE',
  ),
  eventRow(
    'Russian Ctrl+Shift+Е (KeyT) runs new-tab app shortcut',
    LINUX,
    { key: 'Е', code: 'KeyT', ctrlKey: true, shiftKey: true },
    'C-t',
    'CREATE_TAB',
    { shortcut: 'core.tab.new' },
  ),
  keyRow(
    'Russian Ctrl+Alt+ф (KeyA) sends C-M-a',
    LINUX,
    { key: 'ф', code: 'KeyA', ctrlKey: true, altKey: true },
    'C-M-a',
  ),
  // Per docs/TMUX-KEYS.md: bare Alt with a non-ASCII character stays literal text.
  textRow('Russian bare Alt+ф (KeyA) stays literal text', LINUX, opt('ф', 'KeyA'), 'M-ф'),

  // ISO & JIS extra physical keys on Mac Option
  // Spanish/Italian Mac Option+[ and Option+] remain an open product call.
  textRow('ISO Mac Option+IntlBackslash -> @', MAC, opt('@', 'IntlBackslash')),
  textRow('ISO Mac Option+IntlBackslash -> \\', MAC, opt('\\', 'IntlBackslash')),
  textRow('ISO Mac Option+IntlBackslash -> |', MAC, opt('|', 'IntlBackslash')),
  textRow('ISO Mac Option+IntlBackslash -> ~', MAC, opt('~', 'IntlBackslash')),
  textRow('JIS Mac Option+IntlRo -> \\', MAC, opt('\\', 'IntlRo')),
  textRow('JIS Mac Option+IntlYen -> \\', MAC, opt('\\', 'IntlYen')),

  // Numpad, Dead keys, IME, non-BMP
  keyRow('NumpadEnter sends Enter', LINUX, { key: 'Enter', code: 'NumpadEnter' }, 'Enter'),
  textRow('Numpad1 types literal 1', LINUX, { key: '1', code: 'Numpad1' }),
  textRow('NumpadAdd types literal +', LINUX, { key: '+', code: 'NumpadAdd' }),
  suppressedRow('Dead key', LINUX, { key: 'Dead', code: 'BracketLeft' }, false, ''),
  suppressedRow(
    'IME composing keydown',
    LINUX,
    { key: 'a', code: 'KeyA', isComposing: true },
    true,
    'a',
  ),
  suppressedRow(
    'IME Process keyCode 229',
    LINUX,
    { key: 'Process', code: 'KeyA', keyCode: 229 },
    false,
    '',
  ),
  suppressedRow(
    'Safari IME confirming Enter keyCode 229',
    MAC,
    { key: 'Enter', code: 'Enter', keyCode: 229 },
    false,
    'Enter',
  ),
  textRow('Non-BMP emoji 😀 types as literal text', LINUX, { key: '😀', code: '' }, ''),
];

const PREFIX_BINDINGS = [
  ['1', 'select-window -t :=1'],
  ['2', 'select-window -t :=2'],
  ['3', 'select-window -t :=3'],
  ['5', 'select-window -t :=5'],
  ['7', 'select-window -t :=7'],
  ['!', 'break-pane'],
  ['"', 'split-window'],
  ['%', 'split-window -h'],
  ['&', 'kill-window'],
  ['[', 'copy-mode'],
  ['C-M-[', 'kill-window'],
].map(([key, command]) => ({ key, command, repeat: false }));

interface PrefixRow {
  readonly label: string;
  readonly platform: Platform;
  readonly init: KeyInit;
  readonly command: string;
  readonly prelude?: readonly KeyInit[];
}

const prefixRow = (
  label: string,
  platform: Platform,
  init: KeyInit,
  command: string,
  prelude?: readonly KeyInit[],
): PrefixRow => ({ label, platform, init, command, prelude });

const PREFIX_MATRIX: readonly PrefixRow[] = [
  prefixRow(
    'AZERTY shifted 1 -> window 1',
    LINUX,
    { key: '1', code: 'Digit1', shiftKey: true },
    'select-window -t :=1',
  ),
  prefixRow(
    'AZERTY shifted 2 -> window 2',
    LINUX,
    { key: '2', code: 'Digit2', shiftKey: true },
    'select-window -t :=2',
  ),
  prefixRow(
    'AZERTY shifted 3 -> window 3',
    LINUX,
    { key: '3', code: 'Digit3', shiftKey: true },
    'select-window -t :=3',
  ),
  prefixRow(
    'AZERTY shifted 5 -> window 5',
    LINUX,
    { key: '5', code: 'Digit5', shiftKey: true },
    'select-window -t :=5',
  ),
  prefixRow(
    'AZERTY shifted 7 -> window 7',
    LINUX,
    { key: '7', code: 'Digit7', shiftKey: true },
    'select-window -t :=7',
  ),
  prefixRow(
    'AZERTY unshifted & -> kill-window',
    LINUX,
    { key: '&', code: 'Digit1' },
    'kill-window',
  ),
  prefixRow(
    'AZERTY unshifted " -> split-window',
    LINUX,
    { key: '"', code: 'Digit3' },
    'split-window',
  ),
  prefixRow(
    'US shifted % -> split-window -h',
    LINUX,
    { key: '%', code: 'Digit5', shiftKey: true },
    'split-window -h',
  ),
  prefixRow(
    'German Win AltGraph + AltGr+8 ([) -> copy-mode',
    WIN,
    altGr('[', 'Digit8'),
    'copy-mode',
    [{ key: 'AltGraph', code: 'AltRight' }],
  ),
  prefixRow('German Mac Option+5 ([) -> copy-mode', MAC, opt('[', 'Digit5'), 'copy-mode'),
];

describe('keyboardLayoutMatrix: browser keydowns across platforms and layouts', () => {
  it.each(MATRIX)('routes $label through helpers and keyboardActor', (row) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(row.platform);
    const mac = row.platform === MAC;
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });

    const raw = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...row.init });
    const normalized = withKeyName(raw);
    expect(isTextKey(normalized)).toBe(row.isText);
    expect(formatTmuxKey(normalized)).toBe(row.tmuxKey);
    expect(bindingKeyOf(normalized)).toBe(row.bindingKey);
    expect(appShortcutFor(normalized, mac)).toBe(row.shortcut);

    const { actor, events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        tables: {},
        prefix_bindings: PREFIX_BINDINGS,
        root_bindings: [
          { key: 'M-@', command: 'next-window' },
          { key: 'C-M-@', command: 'next-window' },
        ],
      },
    });
    events.length = 0;

    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...row.init });
    window.dispatchEvent(event);
    actor.stop();

    const commands = sendCommands(events);
    const expected = row.actor;
    switch (expected.kind) {
      case 'text':
        expect(commands).toEqual([`send-keys -t %3 -l -- '${expected.text}'`]);
        break;
      case 'key':
        expect(commands).toEqual([expected.command]);
        break;
      case 'event': {
        expect(commands).toEqual([]);
        const hit = events.find((e) => e.type === expected.type);
        expect(hit).toBeDefined();
        if (expected.match) expect(hit).toMatchObject(expected.match);
        break;
      }
      case 'copy':
        expect(commands).toEqual([]);
        expect(event.defaultPrevented).toBe(true);
        expect(execCommand).toHaveBeenCalledWith('copy');
        break;
      case 'passthrough':
        expect(commands).toEqual([]);
        expect(event.defaultPrevented).toBe(false);
        break;
      case 'suppressed':
        expect(commands).toEqual([]);
        expect(events.filter((e) => e.type !== 'KEY_PRESS')).toEqual([]);
        if (expected.prevented !== undefined) {
          expect(event.defaultPrevented).toBe(expected.prevented);
        }
        break;
    }
  });

  it.each(PREFIX_MATRIX)('resolves prefix + $label to the layout character binding', (row) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(row.platform);
    const keyEvent = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...row.init });
    expect(bindingKeyOf(keyEvent)).toBe(row.init.key);

    const { actor, events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        tables: {},
        prefix_bindings: PREFIX_BINDINGS,
        root_bindings: [],
      },
    });
    events.length = 0;

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'a',
        code: 'KeyA',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    for (const step of row.prelude ?? []) {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...step }),
      );
    }
    window.dispatchEvent(keyEvent);
    actor.stop();

    const commands = sendCommands(events);
    expect(commands).toHaveLength(1);
    expect(commands[0].split(' \\; ').pop()).toBe(row.command);
  });
});
