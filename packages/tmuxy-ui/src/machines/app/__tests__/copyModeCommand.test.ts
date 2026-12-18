/**
 * `copy-mode` typed at the prompt or bound to a key, by its flags: `-u` (stock
 * `prefix PageUp`) opens copy mode a page up, `-q` leaves it, and a flag the
 * client does not draw goes to tmux as it came.
 */

import { describe, it, expect } from 'vitest';
import { recorder, startApp } from '../../../test/app';
import { cellLine, copyModeView, modelPane } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { toTmuxCommand, type TmuxOp } from '../../../domain/commands';
import type { CopyModeState } from '../../../domain/copyMode';

const PANE = pid('%1');

/** A 14-row pane over 288 rows of history, its cursor on the last row. */
function appWithPane(copyModeStates: Record<string, CopyModeState> = {}) {
  const rows = Array.from({ length: 14 }, (_, i) => cellLine(`row ${i}`));
  const pane = modelPane(PANE, wid('@0'), {
    content: rows,
    height: 14,
    historySize: 288,
    cursorY: 13,
    active: true,
  });
  const tmux = recorder();
  const store = recorder();
  const actor = startApp({
    context: { panes: [pane], activePaneId: PANE, activeWindowId: wid('@0'), copyModeStates },
    actors: { tmuxActor: tmux.logic, tmuxStoreActor: store.logic },
  });
  const view = () => actor.getSnapshot().context.copyModeStates[PANE];
  const toTmux = () => tmux.ops().map(toTmuxCommand);
  const toStore = () => store.received as unknown as Array<{ op: TmuxOp; wire?: string }>;
  return { actor, view, toTmux, toStore };
}

describe('copy-mode by its flags', () => {
  it('copy-mode alone opens copy mode at the bottom', () => {
    const { actor, view, toTmux } = appWithPane();
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'copy-mode' });
    expect([view().scrollTop, view().cursorRow]).toEqual([288, 301]);
    expect(toTmux()).toContain('copy-mode -t %1');
  });

  it('copy-mode -u opens copy mode a page up, the cursor where it was on the screen', () => {
    const { actor, view, toTmux } = appWithPane();
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'copy-mode -u' });
    expect([view().scrollTop, view().cursorRow]).toEqual([274, 287]);
    expect(toTmux()).toContain('copy-mode -u -t %1');
  });

  it('copy-mode -q leaves copy mode as q does', () => {
    const { actor, view, toTmux } = appWithPane({ [PANE]: copyModeView() });
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'copy-mode -q -t %1' });
    expect(view()).toBeUndefined();
    expect(toTmux()).toContain('send-keys -t %1 -X cancel');
  });

  it('a flag the client does not draw goes to tmux as it came', () => {
    const { actor, view, toStore } = appWithPane();
    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'copy-mode -e' });
    expect(view()).toBeUndefined();
    expect(toStore().map((s) => s.wire)).toEqual(['copy-mode -e']);
  });
});
