/**
 * `@tmuxy-option-as-meta` on macOS: off (default) preserves macOS Option
 * character composition (Option+f -> ƒ) with only Option+h/j/k/l mapped to
 * Meta; on makes Option send Meta (`M-<key>`) for every key via physical code
 * (including dead keys like Option+e/u/n/i/` and Option+Space) while leaving
 * Cmd+Option chords untouched.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fromCallback } from 'xstate';
import { pid } from '../../../test/wire';
import { getMobileInput } from '../../../infra/dom/mobileKeyboard';
import { uiPrefsState } from '../../app/states/uiPrefs';
import { uiPrefsActions } from '../../app/actions/uiPrefs';
import { mountState, sendAndGetContext } from '../../app/states/__tests__/testHarness';
import { actionRun } from '../../actionRuns';
import { formatTmuxKey, isOptionAsMetaChord, isTextKey } from '../keyboard/keyFormatting';
import { lastSendCommand, pressKey, sendCommands, spawnKeyboardActor } from './keyboardHarness';

afterEach(() => vi.restoreAllMocks());

const MAC = 'MacIntel';
const LINUX = 'Linux x86_64';

const typed = (text: string) => `send-keys -t %3 -l -- '${text}'`;
const chord = (name: string) => `send-keys -t %3 ${name}`;

function dispatch(
  platform: string,
  optionAsMeta: boolean,
  init: KeyboardEventInit,
  target: EventTarget = window,
) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  const { events } = spawnKeyboardActor(pid('%3'), { optionAsMeta });
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return { command: lastSendCommand(events), events, defaultPrevented: event.defaultPrevented };
}

describe('keyboardActor: Option as Meta on macOS', () => {
  it('preserves macOS character typing when optionAsMeta is off (default)', () => {
    expect(dispatch(MAC, false, { key: 'ƒ', code: 'KeyF', altKey: true }).command).toBe(typed('ƒ'));
    expect(dispatch(MAC, false, { key: '∫', code: 'KeyB', altKey: true }).command).toBe(typed('∫'));
    expect(dispatch(MAC, false, { key: '∂', code: 'KeyD', altKey: true }).command).toBe(typed('∂'));
    expect(dispatch(MAC, false, { key: '≥', code: 'Period', altKey: true }).command).toBe(
      typed('≥'),
    );
    expect(dispatch(MAC, false, { key: '˙', code: 'KeyH', altKey: true }).command).toBe(
      chord('M-h'),
    );
    expect(dispatch(MAC, false, { key: '∆', code: 'KeyJ', altKey: true }).command).toBe(
      chord('M-j'),
    );
    expect(dispatch(MAC, false, { key: '˚', code: 'KeyK', altKey: true }).command).toBe(
      chord('M-k'),
    );
    expect(dispatch(MAC, false, { key: '¬', code: 'KeyL', altKey: true }).command).toBe(
      chord('M-l'),
    );

    const dead = dispatch(MAC, false, { key: 'Dead', code: 'KeyE', altKey: true, keyCode: 229 });
    expect(dead.command).toBeUndefined();
    expect(dead.defaultPrevented).toBe(false);
  });

  it.each([
    ['Option+f -> M-f', { key: 'ƒ', code: 'KeyF', altKey: true }, chord('M-f')],
    ['Option+b -> M-b', { key: '∫', code: 'KeyB', altKey: true }, chord('M-b')],
    ['Option+d -> M-d', { key: '∂', code: 'KeyD', altKey: true }, chord('M-d')],
    [
      'Option+Shift+f -> M-F',
      { key: 'Ï', code: 'KeyF', altKey: true, shiftKey: true },
      chord('M-F'),
    ],
    ['Option+h -> M-h', { key: '˙', code: 'KeyH', altKey: true }, chord('M-h')],
    ['Option+j -> M-j', { key: '∆', code: 'KeyJ', altKey: true }, chord('M-j')],
    ['Option+k -> M-k', { key: '˚', code: 'KeyK', altKey: true }, chord('M-k')],
    ['Option+l -> M-l', { key: '¬', code: 'KeyL', altKey: true }, chord('M-l')],
    [
      'Option+Shift+h -> M-H',
      { key: 'Ó', code: 'KeyH', altKey: true, shiftKey: true },
      chord('M-H'),
    ],
    ['Option+. -> M-.', { key: '≥', code: 'Period', altKey: true }, chord('M-.')],
    [
      'Option+Shift+. -> M->',
      { key: '˘', code: 'Period', altKey: true, shiftKey: true },
      chord('M->'),
    ],
    ['Option+, -> M-,', { key: '≤', code: 'Comma', altKey: true }, chord('M-,')],
    ['Option+/ -> M-/', { key: '÷', code: 'Slash', altKey: true }, chord('M-/')],
    [
      'Option+Shift+/ -> M-?',
      { key: '¿', code: 'Slash', altKey: true, shiftKey: true },
      chord('M-?'),
    ],
    ['Option+- -> M--', { key: '–', code: 'Minus', altKey: true }, chord('M--')],
    [
      'Option+Shift+- -> M-_',
      { key: '—', code: 'Minus', altKey: true, shiftKey: true },
      chord('M-_'),
    ],
    ['Option+; -> quoted M-;', { key: '…', code: 'Semicolon', altKey: true }, chord("'M-;'")],
    ["Option+' -> quoted M-'", { key: 'æ', code: 'Quote', altKey: true }, chord("'M-'\\'''")],
    ['Option+\\ -> quoted M-\\', { key: '«', code: 'Backslash', altKey: true }, chord("'M-\\'")],
    ['Option+5 -> M-5', { key: '∞', code: 'Digit5', altKey: true }, chord('M-5')],
    [
      'Option+Shift+5 -> M-%',
      { key: 'ﬁ', code: 'Digit5', altKey: true, shiftKey: true },
      chord('M-%'),
    ],
    [
      'Option+Space (NBSP) -> M-Space',
      { key: '\u00a0', code: 'Space', altKey: true },
      chord('M-Space'),
    ],
    [
      'Option+Backspace -> M-BSpace',
      { key: 'Backspace', code: 'Backspace', altKey: true },
      chord('M-BSpace'),
    ],
    [
      'Option+e (dead key) -> M-e',
      { key: 'Dead', code: 'KeyE', altKey: true, keyCode: 229 },
      chord('M-e'),
    ],
    [
      'Option+u (dead key) -> M-u',
      { key: 'Dead', code: 'KeyU', altKey: true, keyCode: 229 },
      chord('M-u'),
    ],
    [
      'Option+n (dead key) -> M-n',
      { key: 'Dead', code: 'KeyN', altKey: true, keyCode: 229 },
      chord('M-n'),
    ],
    [
      'Option+i (dead key) -> M-i',
      { key: 'Dead', code: 'KeyI', altKey: true, keyCode: 229 },
      chord('M-i'),
    ],
    [
      'Option+` (dead key) -> M-`',
      { key: 'Dead', code: 'Backquote', altKey: true, keyCode: 229 },
      chord('M-`'),
    ],
    [
      'Ctrl+Option+f -> C-M-f',
      { key: 'ƒ', code: 'KeyF', ctrlKey: true, altKey: true },
      chord('C-M-f'),
    ],
  ])('sends Meta and prevents default when optionAsMeta is on: %s', (_label, init, expected) => {
    const result = dispatch(MAC, true, init);
    expect(result.command).toBe(expected);
    expect(result.defaultPrevented).toBe(true);
  });

  it('prevents default even when focus is on the hidden mobile input', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(MAC);
    const { events } = spawnKeyboardActor(pid('%3'), { optionAsMeta: true });
    const hiddenInput = getMobileInput();
    expect(hiddenInput).not.toBeNull();
    const event = new KeyboardEvent('keydown', {
      key: 'ƒ',
      code: 'KeyF',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    hiddenInput!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(lastSendCommand(events)).toBe(chord('M-f'));
  });

  it('does not swallow Cmd+Option shortcuts such as DevTools (Cmd+Option+I) or Close Tab (Cmd+Option+W)', () => {
    const devTools = dispatch(MAC, true, {
      key: 'Dead',
      code: 'KeyI',
      metaKey: true,
      altKey: true,
      keyCode: 229,
    });
    expect(devTools.command).toBeUndefined();
    expect(devTools.defaultPrevented).toBe(false);

    const closeTab = dispatch(MAC, true, {
      key: '∑',
      code: 'KeyW',
      metaKey: true,
      altKey: true,
    });
    expect(closeTab.command).toContain('kill-window');
    expect(closeTab.command).not.toContain('send-keys');
  });

  it('matches root and prefix M-<key> bindings when optionAsMeta is on', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(MAC);
    const { events, set } = spawnKeyboardActor(pid('%3'), { optionAsMeta: true });
    set({
      keybindings: {
        prefix_key: 'C-a',
        tables: {},
        prefix_bindings: [{ key: 'M-o', command: 'rotate-window -D' }],
        root_bindings: [{ key: 'M-f', command: 'next-window' }],
      },
    });
    events.length = 0;

    pressKey({ key: 'ƒ', code: 'KeyF', altKey: true });
    pressKey({ key: 'a', code: 'KeyA', ctrlKey: true });
    pressKey({ key: 'ø', code: 'KeyO', altKey: true });

    expect(sendCommands(events).map((c) => c.split(' \\; ').pop())).toEqual([
      'next-window',
      'rotate-window -D',
    ]);
  });

  it('leaves non-macOS platforms unchanged even when optionAsMeta is on', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(LINUX);
    const event = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', altKey: true });
    expect(isOptionAsMetaChord(event, true)).toBe(false);
    expect(isTextKey(event, true)).toBe(false);
    expect(formatTmuxKey(event, true)).toBe('M-f');
  });

  it('core.option-as-meta.toggle flips optionAsMeta in uiPrefs and respects tmuxy.conf pin', () => {
    expect(actionRun('core.option-as-meta.toggle')).toEqual({
      kind: 'event',
      event: { type: 'TOGGLE_OPTION_AS_META' },
    });

    const invoked: Array<{ cmd: string; args: unknown }> = [];
    const actor = mountState(
      uiPrefsState,
      uiPrefsActions,
      {},
      {
        extraActors: {
          tmux: fromCallback<{ type: string; cmd?: string; args?: unknown }>(({ receive }) => {
            receive((e) => {
              if (e.type === 'INVOKE' && e.cmd) invoked.push({ cmd: e.cmd, args: e.args });
            });
          }),
        },
      },
    );
    try {
      expect((actor.getSnapshot().context as { optionAsMeta: boolean }).optionAsMeta).toBe(false);
      let ctx = sendAndGetContext(actor, { type: 'TOGGLE_OPTION_AS_META' });
      expect(ctx.optionAsMeta).toBe(true);
      expect(invoked).toContainEqual({ cmd: 'set_option_as_meta', args: { enabled: true } });

      // Pinned in tmuxy.conf: menu toggle is a no-op.
      invoked.length = 0;
      ctx = sendAndGetContext(actor, {
        type: 'THEME_SETTINGS_RECEIVED',
        theme: 'default',
        mode: 'auto',
        pinned: ['@tmuxy-option-as-meta'],
      });
      expect(ctx.optionAsMeta).toBe(false);
      ctx = sendAndGetContext(actor, { type: 'TOGGLE_OPTION_AS_META' });
      expect(ctx.optionAsMeta).toBe(false);
      expect(invoked).toEqual([]);
    } finally {
      actor.stop();
    }
  });
});
