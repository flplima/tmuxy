/**
 * A key after the prefix is looked up as the character the user's own layout
 * typed. Shift is how many layouts reach a digit or a plain punctuation mark
 * (AZERTY's digit row, QWERTZ's `;` and `/`), so a held Shift never turns that
 * character into the one a US keyboard has on the same key.
 */

import { describe, expect, it } from 'vitest';
import { pid } from '../../../test/wire';
import { lastSendCommand, pressKey, spawnKeyboardActor } from './keyboardHarness';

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
});
