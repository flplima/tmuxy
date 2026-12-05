/**
 * The app shortcut table, per platform: which chord runs which action on a
 * Mac and on Linux, and which keys it leaves to the pane.
 */

import { describe, expect, it } from 'vitest';
import {
  APP_SHORTCUTS,
  appShortcutAccelerator,
  appShortcutFor,
  appShortcutHint,
  appShortcutMenuHint,
} from '../appShortcuts';
import { formatTmuxKey } from '../../machines/actors/keyboard/keyFormatting';

type Init = Partial<
  Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>
> & { altGraph?: boolean };

function key(init: Init) {
  const { altGraph, ...rest } = init;
  return {
    key: '',
    code: '',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    getModifierState: (m: string) => m === 'AltGraph' && Boolean(altGraph),
    ...rest,
  };
}

const letter = (l: string, mods: Init = {}) =>
  key({ key: mods.shiftKey ? l.toUpperCase() : l, code: `Key${l.toUpperCase()}`, ...mods });

describe('app shortcuts on a Mac', () => {
  const on = (init: ReturnType<typeof key>) => appShortcutFor(init, true);
  const cmd = { metaKey: true };

  it('maps the Cmd chords a terminal app has to their actions', () => {
    expect(on(letter('t', cmd))).toBe('core.tab.new');
    expect(on(letter('w', cmd))).toBe('core.pane.close');
    expect(on(letter('w', { ...cmd, altKey: true }))).toBe('core.tab.close');
    expect(on(letter('w', { ...cmd, shiftKey: true }))).toBe('core.window.close');
    expect(on(letter('n', cmd))).toBe('core.window.new');
    expect(on(letter('d', cmd))).toBe('core.pane.split-right');
    expect(on(letter('d', { ...cmd, shiftKey: true }))).toBe('core.pane.split-below');
    expect(on(key({ key: '}', code: 'BracketRight', ...cmd, shiftKey: true }))).toBe(
      'core.tab.next',
    );
    expect(on(key({ key: '{', code: 'BracketLeft', ...cmd, shiftKey: true }))).toBe(
      'core.tab.previous',
    );
    expect(on(key({ key: ']', code: 'BracketRight', ...cmd }))).toBe('core.pane.next');
    expect(on(key({ key: '[', code: 'BracketLeft', ...cmd }))).toBe('core.pane.previous');
    expect(on(key({ key: ',', code: 'Comma', ...cmd }))).toBe('core.customize.toggle');
    expect(on(key({ key: '=', code: 'Equal', ...cmd }))).toBe('core.font.bigger');
    expect(on(key({ key: '+', code: 'Equal', ...cmd, shiftKey: true }))).toBe('core.font.bigger');
    expect(on(key({ key: '-', code: 'Minus', ...cmd }))).toBe('core.font.smaller');
    expect(on(key({ key: '0', code: 'Digit0', ...cmd }))).toBe('core.font.reset');
  });

  it('leaves Ctrl chords, the OS keys and the ones with their own handler alone', () => {
    expect(on(letter('t', { ctrlKey: true }))).toBeNull();
    expect(on(letter('w', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(on(key({ key: '=', code: 'Equal', ctrlKey: true }))).toBeNull();
    for (const l of ['q', 'h', 'm', 'c', 'v', 'k']) expect(on(letter(l, cmd))).toBeNull();
    expect(on(key({ key: '1', code: 'Digit1', ...cmd }))).toBeNull();
  });

  it('reads a letter by the layout, and by its place when the layout types no Latin letter', () => {
    // Dvorak: the key in QWERTY's T place types y.
    expect(on(key({ key: 'y', code: 'KeyT', ...cmd }))).toBeNull();
    expect(on(key({ key: 't', code: 'KeyK', ...cmd }))).toBe('core.tab.new');
    // Russian: the T place types е.
    expect(on(key({ key: 'е', code: 'KeyT', ...cmd }))).toBe('core.tab.new');
  });
});

describe('app shortcuts on Linux', () => {
  const on = (init: ReturnType<typeof key>) => appShortcutFor(init, false);
  const cs = { ctrlKey: true, shiftKey: true };

  it('maps the same actions to Ctrl+Shift, Alt standing in for the Mac’s second modifier', () => {
    expect(on(letter('t', cs))).toBe('core.tab.new');
    expect(on(letter('w', cs))).toBe('core.pane.close');
    expect(on(letter('w', { ...cs, altKey: true }))).toBe('core.tab.close');
    expect(on(letter('q', cs))).toBe('core.window.close');
    expect(on(letter('n', cs))).toBe('core.window.new');
    expect(on(letter('d', cs))).toBe('core.pane.split-right');
    expect(on(letter('d', { ...cs, altKey: true }))).toBe('core.pane.split-below');
    expect(on(key({ key: '}', code: 'BracketRight', ...cs }))).toBe('core.tab.next');
    expect(on(key({ key: '{', code: 'BracketLeft', ...cs }))).toBe('core.tab.previous');
    expect(on(key({ key: '<', code: 'Comma', ...cs }))).toBe('core.customize.toggle');
    expect(on(key({ key: '=', code: 'Equal', ctrlKey: true }))).toBe('core.font.bigger');
    expect(on(key({ key: '-', code: 'Minus', ctrlKey: true }))).toBe('core.font.smaller');
  });

  it('never takes a plain Ctrl key from the pane, nor a Super chord', () => {
    for (const l of ['w', 't', 'd', 'n', 'q', 'c', 'v']) {
      expect(on(letter(l, { ctrlKey: true }))).toBeNull();
      expect(on(letter(l, { metaKey: true }))).toBeNull();
    }
    expect(on(key({ key: ']', code: 'BracketRight', ctrlKey: true }))).toBeNull();
    expect(on(key({ key: '[', code: 'BracketLeft', ctrlKey: true }))).toBeNull();
    // Ctrl+_ is readline's undo; Ctrl+0 is Show All Tabs.
    expect(on(key({ key: '_', code: 'Minus', ...cs }))).toBeNull();
    expect(on(key({ key: '0', code: 'Digit0', ctrlKey: true }))).toBeNull();
  });

  it('leaves a character AltGr types to the pane', () => {
    expect(on(letter('w', { ...cs, altKey: true, altGraph: true }))).toBeNull();
  });
});

describe('app shortcut accelerators', () => {
  it('writes each chord as the native menu takes it, and as a key hint', () => {
    expect(appShortcutAccelerator('core.tab.new', true)).toBe('Cmd+T');
    expect(appShortcutAccelerator('core.tab.new', false)).toBe('Ctrl+Shift+T');
    expect(appShortcutAccelerator('core.tab.next', true)).toBe('Cmd+Shift+]');
    expect(appShortcutAccelerator('core.tab.close', true)).toBe('Cmd+Alt+W');
    expect(appShortcutAccelerator('core.pane.split-below', false)).toBe('Ctrl+Shift+Alt+D');
    expect(appShortcutAccelerator('core.pane.next', false)).toBeUndefined();
    expect(appShortcutAccelerator('core.font.reset', false)).toBeUndefined();
    expect(appShortcutAccelerator('core.font.bigger', false)).toBe('Ctrl+=');
    expect(appShortcutHint('core.pane.close', false)).toBe('ctrl+shift+w');
  });

  it('gives no two actions the same chord on one platform', () => {
    for (const mac of [true, false]) {
      const chords = APP_SHORTCUTS.map((s) => appShortcutAccelerator(s.action, mac)).filter(
        Boolean,
      );
      expect(new Set(chords).size).toBe(chords.length);
    }
  });
});

describe('app shortcut menu hints', () => {
  const cs = { ctrlKey: true, shiftKey: true };
  const desktop = { isMac: false, isTauri: true };

  it('yields to a root binding on the name tmux gives the pressed chord', () => {
    const pressed: Array<[string, boolean, Init]> = [
      ['core.tab.new', false, letter('t', cs)],
      ['core.pane.split-below', false, letter('d', { ...cs, altKey: true })],
      ['core.tab.next', false, key({ key: '}', code: 'BracketRight', ...cs })],
      ['core.customize.toggle', false, key({ key: '<', code: 'Comma', ...cs })],
      ['core.font.bigger', false, key({ key: '=', code: 'Equal', ctrlKey: true })],
      ['core.tab.new', true, letter('t', { metaKey: true })],
    ];
    for (const [action, mac, init] of pressed) {
      const bound = new Set([formatTmuxKey(key(init) as unknown as KeyboardEvent)]);
      const host = { isMac: mac, isTauri: true };
      expect(appShortcutMenuHint(action, host, new Set())).toBeDefined();
      expect(appShortcutMenuHint(action, host, bound)).toBeUndefined();
    }
  });

  it('has none for the text-size keys in a browser, which zooms its page', () => {
    expect(appShortcutMenuHint('core.font.bigger', desktop, new Set())).toBe('ctrl+=');
    expect(
      appShortcutMenuHint('core.font.bigger', { ...desktop, isTauri: false }, new Set()),
    ).toBeUndefined();
  });
});
