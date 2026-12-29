import { describe, expect, it } from 'vitest';
import { markReplayedPreviewKey } from '../../../infra/dom/replayedKeys';
import { pid } from '../../../test/wire';
import { lastSendCommand, sendCommands, spawnKeyboardActor } from './keyboardHarness';

const NAV = '/home/u/.local/share/tmuxy/bin/tmuxy/nav';

function dispatchReplayed(init: KeyboardEventInit) {
  window.dispatchEvent(
    markReplayedPreviewKey(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
    ),
  );
}

describe('keyboardActor — preview-replayed keys', () => {
  it('allows Ctrl+C, prefix activation, and navigation root bindings while blocking chained prefix chords, zoom, tab jumps, and arbitrary root commands', () => {
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        prefix_bindings: [{ key: 'x', command: 'kill-pane', repeat: false }],
        root_bindings: [
          { key: 'C-h', command: 'tmuxy-nav-left', repeat: false },
          // As tmux lists the same binding, its alias expanded.
          { key: 'C-l', command: `run-shell "bash ${NAV} right #{pane_id}"`, repeat: false },
          { key: 'C-e', command: "run-shell 'touch /tmp/pwn'", repeat: false },
        ],
        tables: {},
      },
    });

    dispatchReplayed({ key: '=', code: 'Equal', ctrlKey: true });
    dispatchReplayed({ key: '2', code: 'Digit2', ctrlKey: true });
    dispatchReplayed({ key: 'e', code: 'KeyE', ctrlKey: true });
    expect(events.some((e) => e.type === 'INCREASE_FONT_SIZE')).toBe(false);
    expect(events.some((e) => e.type === 'SELECT_TAB_BY_POSITION')).toBe(false);
    expect(sendCommands(events)).toEqual([]);

    dispatchReplayed({ key: 'h', code: 'KeyH', ctrlKey: true });
    expect(lastSendCommand(events)).toContain('tmuxy-nav-left');

    dispatchReplayed({ key: 'l', code: 'KeyL', ctrlKey: true });
    expect(lastSendCommand(events)).toContain('nav right');

    const beforeChain = sendCommands(events).length;
    dispatchReplayed({ key: 'a', code: 'KeyA', ctrlKey: true });
    expect(events.filter((e) => e.type === 'PREFIX_MODE_CHANGE').pop()).toMatchObject({
      active: true,
    });
    dispatchReplayed({ key: 'x', code: 'KeyX', ctrlKey: true });
    expect(events.filter((e) => e.type === 'PREFIX_MODE_CHANGE').pop()).toMatchObject({
      active: false,
    });
    expect(sendCommands(events).slice(beforeChain)).toEqual([]);

    dispatchReplayed({ key: 'c', code: 'KeyC', ctrlKey: true });
    expect(events.some((e) => e.type === 'COPY_SELECTION')).toBe(true);
  });

  it('keeps a key the platform left unnamed as replayed, bound or not', () => {
    const { events, set } = spawnKeyboardActor(pid('%3'));
    set({
      keybindings: {
        prefix_key: 'C-a',
        prefix_bindings: [],
        root_bindings: [{ key: 'C-F5', command: 'display-message MARK', repeat: false }],
        tables: {},
      },
    });

    dispatchReplayed({ key: 'Unidentified', code: 'F5', ctrlKey: true });
    dispatchReplayed({ key: 'Unidentified', code: 'Home', ctrlKey: true });
    expect(sendCommands(events)).toEqual([]);
  });
});
