import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { lastSendCommand, pressKey, spawnKeyboardActor } from './keyboardHarness';

afterEach(() => vi.restoreAllMocks());

// A layout that reaches an ASCII symbol through Option (Turkish-Q's Option+Q
// = @, German's Option+7 = |, Option+5 = [) reports the symbol as `key` with
// altKey set: the same flags as an Alt chord, told apart by the physical key.
describe('keyboardActor — macOS Option layouts that type ASCII', () => {
  let handle: ReturnType<typeof spawnKeyboardActor>;
  beforeEach(() => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    handle = spawnKeyboardActor(pid('%3'));
  });

  it.each([
    ['@', 'KeyQ', false],
    ['|', 'Digit7', false],
    ['[', 'Digit5', false],
    ['\\', 'Digit7', true],
    ['~', 'KeyN', false],
    ['{', 'Digit8', true],
  ])('types %s from Option+%s (shift %s) as text', (key, code, shiftKey) => {
    pressKey({ key, code, altKey: true, shiftKey });
    expect(lastSendCommand(handle.events)).toBe(`send-keys -t %3 -l -- '${key}'`);
  });

  it('keeps Option+Q as M-q when the layout gives Option no character of its own', () => {
    pressKey({ key: 'q', code: 'KeyQ', altKey: true });
    expect(lastSendCommand(handle.events)).toBe('send-keys -t %3 M-q');
  });

  it('keeps Option+Shift+Q as M-q when the key is the letter itself', () => {
    pressKey({ key: 'Q', code: 'KeyQ', altKey: true, shiftKey: true });
    expect(lastSendCommand(handle.events)).toBe('send-keys -t %3 M-q');
  });

  it('keeps Ctrl+Option+Q a chord', () => {
    pressKey({ key: '@', code: 'KeyQ', altKey: true, ctrlKey: true });
    expect(lastSendCommand(handle.events)).toBe('send-keys -t %3 C-M-@');
  });

  it('runs the prefix binding of the character Option typed', () => {
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        tables: {},
        prefix_bindings: [{ key: '|', command: 'split-window -h', repeat: false }],
        root_bindings: [],
      },
    });
    pressKey({ key: 'a', code: 'KeyA', ctrlKey: true });
    pressKey({ key: '|', code: 'Digit7', altKey: true });
    expect(lastSendCommand(events)).toMatch(/split-window -h$/);
  });
});

describe('keyboardActor — an Option-typed character is not an M- root key', () => {
  it('types @ from Option+Q even with M-@ bound in the root table', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        tables: {},
        prefix_bindings: [],
        root_bindings: [{ key: 'M-@', command: 'next-window' }],
      },
    });
    pressKey({ key: '@', code: 'KeyQ', altKey: true });
    expect(lastSendCommand(events)).toBe("send-keys -t %3 -l -- '@'");
  });
});

describe('keyboardActor — Alt+Shift off a Mac stays a chord', () => {
  it('sends Alt+Shift+2 as M-@ on Linux', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64');
    const handle = spawnKeyboardActor(pid('%3'));
    pressKey({ key: '@', code: 'Digit2', altKey: true, shiftKey: true });
    expect(lastSendCommand(handle.events)).toBe('send-keys -t %3 M-@');
  });
});
