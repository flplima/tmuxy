/**
 * Escape in a focused float closes a normal-screen pane (an idle shell) and
 * reaches the program when the float runs an alternate-screen or
 * mouse-tracking application (vim, fzf, less, TUIs).
 */

import { describe, it, expect } from 'vitest';
import { pid, wid } from '../../../test/wire';
import { modelPane } from '../../../test/model';
import { ownerOf, pressKey, sendCommands, spawnKeyboardActor } from './keyboardHarness';

describe('keyboardActor — Escape in a focused float', () => {
  it('closes a normal-screen float that is not tracking the mouse', () => {
    const floatPane = pid('%9');
    const { events } = spawnKeyboardActor(pid('%3'), {
      panes: [modelPane(pid('%3'), wid('@0'), { active: true }), modelPane(floatPane, wid('@1'))],
      keyboardOwner: ownerOf('float', floatPane),
    });

    pressKey({ key: 'Escape', code: 'Escape' });

    expect(events.filter((e) => e.type === 'CLOSE_FLOAT')).toEqual([
      { type: 'CLOSE_FLOAT', paneId: floatPane },
    ]);
    expect(sendCommands(events)).toEqual([]);
  });

  it('passes Escape to a float on the alternate screen without closing it', () => {
    const floatPane = pid('%9');
    const { events } = spawnKeyboardActor(pid('%3'), {
      panes: [
        modelPane(pid('%3'), wid('@0'), { active: true }),
        modelPane(floatPane, wid('@1'), { alternateOn: true }),
      ],
      keyboardOwner: ownerOf('float', floatPane),
    });

    pressKey({ key: 'Escape', code: 'Escape' });

    expect(events.filter((e) => e.type === 'CLOSE_FLOAT')).toEqual([]);
    expect(sendCommands(events)).toEqual(['send-keys -t %9 Escape']);
  });

  it('passes Escape to a float with mouse tracking enabled without closing it', () => {
    const floatPane = pid('%9');
    const { events } = spawnKeyboardActor(pid('%3'), {
      panes: [
        modelPane(pid('%3'), wid('@0'), { active: true }),
        modelPane(floatPane, wid('@1'), { mouseAnyFlag: true }),
      ],
      keyboardOwner: ownerOf('float', floatPane),
    });

    pressKey({ key: 'Escape', code: 'Escape' });

    expect(events.filter((e) => e.type === 'CLOSE_FLOAT')).toEqual([]);
    expect(sendCommands(events)).toEqual(['send-keys -t %9 Escape']);
  });
});
