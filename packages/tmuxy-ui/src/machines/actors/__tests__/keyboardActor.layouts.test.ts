/**
 * A key after the prefix is looked up as the character the user's own layout
 * typed. Shift is how many layouts reach a digit or a plain punctuation mark
 * (AZERTY's digit row, QWERTZ's `;` and `/`), so a held Shift never turns that
 * character into the one a US keyboard has on the same key. Ctrl+digit's tab
 * jump is the other way round: it reads the digit row by the key's place.
 */

import { describe, expect, it } from 'vitest';
import { pid } from '../../../test/wire';
import { lastSendCommand, pressKey, sendCommands, spawnKeyboardActor } from './keyboardHarness';

/** tmux's own bindings for every key a row below presses. */
const PREFIX_BINDINGS = [
  { key: '1', command: 'select-window -t :=1' },
  { key: '5', command: 'select-window -t :=5' },
  { key: '7', command: 'select-window -t :=7' },
  { key: '!', command: 'break-pane' },
  { key: '%', command: 'split-window -h' },
  { key: '&', command: 'kill-window' },
  { key: "'", command: 'command-prompt -p index' },
  { key: '"', command: 'split-window' },
  { key: ';', command: 'last-pane' },
  { key: ':', command: 'command-prompt' },
  { key: '.', command: 'command-prompt -p move' },
  { key: '>', command: 'display-menu pane' },
  { key: '/', command: 'command-prompt -k -p key' },
];

function afterPrefix(init: KeyboardEventInit): string | undefined {
  const { events, set } = spawnKeyboardActor(pid('%3'));
  set({
    keybindings: {
      prefix_key: 'C-b',
      tables: {},
      root_bindings: [],
      prefix_bindings: PREFIX_BINDINGS.map((binding) => ({ ...binding, repeat: false })),
    },
  });
  pressKey({ key: 'b', code: 'KeyB', ctrlKey: true });
  pressKey(init);
  return lastSendCommand(events)?.split(' \\; ').pop();
}

describe('keyboardActor: a prefix key on a keyboard that is not US', () => {
  it.each([
    ['AZERTY 1 (Shift+&)', { key: '1', code: 'Digit1' }, 'select-window -t :=1'],
    ['AZERTY 5 (Shift+()', { key: '5', code: 'Digit5' }, 'select-window -t :=5'],
    ['AZERTY 7 (Shift+è)', { key: '7', code: 'Digit7' }, 'select-window -t :=7'],
    ['AZERTY . (Shift+;)', { key: '.', code: 'Comma' }, 'command-prompt -p move'],
    ['AZERTY / (Shift+:)', { key: '/', code: 'Period' }, 'command-prompt -k -p key'],
    ['QWERTZ ; (Shift+,)', { key: ';', code: 'Comma' }, 'last-pane'],
    ['QWERTZ / (Shift+7)', { key: '/', code: 'Digit7' }, 'command-prompt -k -p key'],
    ["QWERTZ ' (Shift+#)", { key: "'", code: 'Backslash' }, 'command-prompt -p index'],
  ])('%s runs its own binding with Shift held', (_name, key, command) => {
    expect(afterPrefix({ ...key, shiftKey: true })).toBe(command);
  });

  it.each([
    ['US % (Shift+5)', { key: '%', code: 'Digit5' }, 'split-window -h'],
    ['US " (Shift+\')', { key: '"', code: 'Quote' }, 'split-window'],
    ['US & (Shift+7)', { key: '&', code: 'Digit7' }, 'kill-window'],
    ['US ! (Shift+1)', { key: '!', code: 'Digit1' }, 'break-pane'],
    ['US : (Shift+;)', { key: ':', code: 'Semicolon' }, 'command-prompt'],
  ])('%s still runs the shifted binding', (_name, key, command) => {
    expect(afterPrefix({ ...key, shiftKey: true })).toBe(command);
  });

  it.each([
    ['AZERTY & (the 1 key, bare)', { key: '&', code: 'Digit1' }, 'kill-window'],
    ['AZERTY " (the 3 key, bare)', { key: '"', code: 'Digit3' }, 'split-window'],
    ['AZERTY ; (bare)', { key: ';', code: 'Comma' }, 'last-pane'],
  ])('%s runs the binding of the character it types', (_name, key, command) => {
    expect(afterPrefix(key)).toBe(command);
  });

  it('keeps the prefix armed across AltGraph and matches the AltGr character, not C-M-key', () => {
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-b',
        tables: {},
        root_bindings: [],
        prefix_bindings: [
          { key: '[', command: 'copy-mode', repeat: false },
          { key: 'C-M-[', command: 'kill-window', repeat: false },
        ],
      },
    });
    pressKey({ key: 'b', code: 'KeyB', ctrlKey: true });
    pressKey({ key: 'AltGraph', code: 'AltRight' });
    pressKey({
      key: '[',
      code: 'Digit8',
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    } as KeyboardEventInit);
    expect(lastSendCommand(events)?.split(' \\; ').pop()).toBe('copy-mode');
  });
});

describe('keyboardActor: Ctrl+digit jumps to a tab by the key, on a keyboard that is not US', () => {
  /** What one Ctrl+digit keydown does: the tab it jumps to, the overview, or what it sends. */
  function ctrlDigit(init: KeyboardEventInit) {
    const { actor, events } = spawnKeyboardActor(pid('%3'));
    pressKey({ ...init, ctrlKey: true });
    actor.stop();
    return {
      tab: events.find((e) => e.type === 'SELECT_TAB_BY_POSITION')?.position,
      overview: events.some((e) => e.type === 'TOGGLE_TAB_OVERVIEW'),
      sent: sendCommands(events),
    };
  }

  it.each([
    ['AZERTY Ctrl+& (the 1 key)', { key: '&', code: 'Digit1' }, 1],
    ['AZERTY Ctrl+è (the 7 key)', { key: 'è', code: 'Digit7' }, 7],
    ['AZERTY Ctrl+Shift+1, as before', { key: '1', code: 'Digit1', shiftKey: true }, 1],
    ['US Ctrl+1', { key: '1', code: 'Digit1' }, 1],
    ['the numpad 3, as before', { key: '3', code: 'Numpad3' }, 3],
  ])('%s jumps to its tab', (_name, key, tab) => {
    expect(ctrlDigit(key)).toEqual({ tab, overview: false, sent: [] });
  });

  it('AZERTY Ctrl+à (the 0 key) shows the overview', () => {
    expect(ctrlDigit({ key: 'à', code: 'Digit0' })).toEqual({
      tab: undefined,
      overview: true,
      sent: [],
    });
  });

  it('US Ctrl+Shift+1 is not a jump: it goes to the pane as before', () => {
    expect(ctrlDigit({ key: '!', code: 'Digit1', shiftKey: true })).toEqual({
      tab: undefined,
      overview: false,
      sent: ['send-keys -t %3 C-!'],
    });
  });
});
