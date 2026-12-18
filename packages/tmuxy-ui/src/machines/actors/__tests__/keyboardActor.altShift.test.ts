/**
 * Alt+Shift+letter is a key of its own in tmux: `M-H` is not `M-h`, and a
 * config may bind both (`bind -n M-H previous-window`). Only Ctrl folds the
 * case, since Ctrl+P and Ctrl+Shift+P are one control character.
 */

import { describe, expect, it } from 'vitest';
import { pid } from '../../../test/wire';
import { pressKey, sendCommands, spawnKeyboardActor } from './keyboardHarness';

function withBindings(root: string[][], prefix: string[][] = []) {
  const { events, set } = spawnKeyboardActor(pid('%3'));
  const bindings = (rows: string[][]) =>
    rows.map(([key, command]) => ({ key, command, repeat: false }));
  set({
    keybindings: {
      prefix_key: 'C-b',
      tables: {},
      prefix_bindings: bindings(prefix),
      root_bindings: bindings(root),
    },
  });
  events.length = 0;
  return events;
}

/** The commands sent, each without the pane pin a binding runs after. */
const ran = (events: Parameters<typeof sendCommands>[0]) =>
  sendCommands(events).map((command) => command.split(' \\; ').pop());

describe('keyboardActor: Alt+Shift+letter keeps its Shift', () => {
  it('runs a root binding on M-H, and leaves M-h to its own', () => {
    const events = withBindings([
      ['M-H', 'previous-window'],
      ['M-h', 'select-pane -L'],
    ]);
    pressKey({ key: 'H', code: 'KeyH', altKey: true, shiftKey: true });
    pressKey({ key: 'h', code: 'KeyH', altKey: true });
    expect(ran(events)).toEqual(['previous-window', 'select-pane -L']);
  });

  it('sends an unbound Alt+Shift+J to the pane as M-J', () => {
    const events = withBindings([]);
    pressKey({ key: 'J', code: 'KeyJ', altKey: true, shiftKey: true });
    pressKey({ key: 'j', code: 'KeyJ', altKey: true });
    expect(sendCommands(events)).toEqual(['send-keys -t %3 M-J', 'send-keys -t %3 M-j']);
  });

  it('runs prefix M-o and prefix M-O each as its own binding', () => {
    const events = withBindings(
      [],
      [
        ['M-o', 'rotate-window -D'],
        ['M-O', 'rotate-window -U'],
      ],
    );
    pressKey({ key: 'b', code: 'KeyB', ctrlKey: true });
    pressKey({ key: 'O', code: 'KeyO', altKey: true, shiftKey: true });
    pressKey({ key: 'b', code: 'KeyB', ctrlKey: true });
    pressKey({ key: 'o', code: 'KeyO', altKey: true });
    expect(ran(events)).toEqual(['rotate-window -U', 'rotate-window -D']);
  });

  it('still folds the case with Ctrl held, and keeps the Mac Option map', () => {
    const events = withBindings([]);
    pressKey({ key: 'P', code: 'KeyP', ctrlKey: true, shiftKey: true });
    pressKey({ key: 'P', code: 'KeyP', ctrlKey: true, altKey: true, shiftKey: true });
    for (const key of ['˙', '∆', '˚', '¬']) pressKey({ key, altKey: true });
    expect(sendCommands(events)).toEqual([
      'send-keys -t %3 C-p',
      'send-keys -t %3 C-M-p',
      'send-keys -t %3 M-h',
      'send-keys -t %3 M-j',
      'send-keys -t %3 M-k',
      'send-keys -t %3 M-l',
    ]);
  });
});
