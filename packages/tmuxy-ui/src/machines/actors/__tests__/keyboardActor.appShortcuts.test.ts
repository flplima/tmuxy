/**
 * The app shortcuts through the keyboard actor: a chord runs its action and
 * nothing of it reaches the pane, a plain Ctrl key still does, and a root
 * binding on the key wins.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { pressKey, sendCommands, spawnKeyboardActor } from './keyboardHarness';

const BINDINGS = {
  prefix_key: 'C-a',
  tables: {},
  prefix_bindings: [],
  root_bindings: [{ key: 'C-h', command: 'tmuxy-nav-left', repeat: false }],
};

const types = (events: Array<{ type: string }>) =>
  events.map((e) => e.type).filter((t) => t !== 'KEY_PRESS' && t !== 'TEST_SET_CONTEXT');

describe('keyboardActor — app shortcuts off a Mac', () => {
  it('Ctrl+Shift+T opens a tab and Ctrl+Shift+W closes the pane, typing nothing', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true });
    pressKey({ key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true });

    expect(types(events)).toEqual(['CREATE_TAB', 'CLOSE_PANE']);
    expect(sendCommands(events)).toEqual([]);
  });

  it('Ctrl+Shift+D splits through the op, and Ctrl+Shift+] moves to the next tab', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: 'D', code: 'KeyD', ctrlKey: true, shiftKey: true });
    pressKey({ key: '}', code: 'BracketRight', ctrlKey: true, shiftKey: true });

    const commands = sendCommands(events);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toMatch(/^split-window -h/);
    expect(commands[1]).toMatch(/next-window|select-window -n/);
    expect(commands.join('\n')).not.toMatch(/send-keys|C-d|C-\}/);
  });

  it('plain Ctrl+W, Ctrl+T, Ctrl+D and Ctrl+N still reach the pane', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    for (const l of ['w', 't', 'd', 'n']) {
      pressKey({ key: l, code: `Key${l.toUpperCase()}`, ctrlKey: true });
    }

    expect(types(events).filter((t) => t !== 'DISPATCH_OP')).toEqual([]);
    expect(sendCommands(events)).toEqual(
      ['w', 't', 'd', 'n'].map((l) => expect.stringContaining(`C-${l}`)),
    );
  });

  it('Ctrl+Shift+N is the OS window’s: in a browser it opens no tab and nothing runs', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true });

    expect(types(events).filter((t) => t !== 'DISPATCH_OP')).toEqual([]);
  });

  it('a root binding on the key tmux would get wins over the shortcut', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({
      keybindings: {
        ...BINDINGS,
        root_bindings: [{ key: 'C-t', command: 'display-message mine', repeat: false }],
      },
    });

    pressKey({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true });

    expect(types(events)).not.toContain('CREATE_TAB');
    expect(sendCommands(events)).toEqual([expect.stringContaining('display-message mine')]);
  });

  it('Ctrl+_ (readline’s undo) reaches the pane instead of shrinking the text', () => {
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });

    expect(types(events)).not.toContain('DECREASE_FONT_SIZE');
    expect(sendCommands(events)).toHaveLength(1);
  });
});

describe('keyboardActor — app shortcuts on a Mac', () => {
  afterEach(() => vi.restoreAllMocks());

  it('Cmd+T and Cmd+W run their actions and are not typed into the pane as M-t, M-w', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: 't', code: 'KeyT', metaKey: true });
    pressKey({ key: 'w', code: 'KeyW', metaKey: true });
    pressKey({ key: 'w', code: 'KeyW', metaKey: true, altKey: true });

    expect(types(events).filter((t) => t !== 'DISPATCH_OP')).toEqual(['CREATE_TAB', 'CLOSE_PANE']);
    expect(sendCommands(events)).toEqual([expect.stringMatching(/^kill-window|^killw/)]);
  });

  it('Ctrl+Shift+T is no shortcut on a Mac: it reaches the pane', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { events, set } = spawnKeyboardActor(pid('%1'));
    set({ keybindings: BINDINGS });

    pressKey({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true });

    expect(types(events)).not.toContain('CREATE_TAB');
    expect(sendCommands(events)).toEqual([expect.stringContaining('C-t')]);
  });
});
