import { describe, it, expect } from 'vitest';
import { actionRun } from '../../../../machines/actionRuns';
import { actionKeyHint } from '../../../../domain/actions/keys';
import type { KeyBindings } from '../../../../domain/wire';

describe('actionRun', () => {
  // Rename Tab renames in the strip, where the name is — not in tmux's prompt
  // at the bottom of the window; Stacked Panes flips the active tab's option.
  it('routes Rename Tab and Stacked Panes to the machine, not to a tmux command', () => {
    expect(actionRun('core.tab.rename')).toEqual({
      kind: 'event',
      event: { type: 'RENAME_ACTIVE_TAB' },
    });
    expect(actionRun('core.tab.stack-toggle')).toEqual({
      kind: 'event',
      event: { type: 'TOGGLE_STACKED_PANES' },
    });
  });
});

describe('actionKeyHint', () => {
  const BINDINGS: KeyBindings = {
    prefix_key: 'C-a',
    repeat_time_ms: 300,
    prefix_bindings: [
      { key: 'c', command: 'new-window -c "#{pane_current_path}"', description: '' },
      { key: 'd', command: 'detach-client', description: '' },
    ],
    root_bindings: [],
    tables: {},
  };

  it('names the binding of what the command does, or the client key when tmux has none', () => {
    expect(actionKeyHint(BINDINGS, 'core.tab.new')).toBe('ctrl+a c');
    expect(actionKeyHint(BINDINGS, 'core.session.detach')).toBe('ctrl+a d');
    expect(actionKeyHint(BINDINGS, 'core.overview.toggle')).toBe('ctrl+0');
    expect(actionKeyHint(BINDINGS, 'core.session.new')).toBeUndefined();
  });
});
