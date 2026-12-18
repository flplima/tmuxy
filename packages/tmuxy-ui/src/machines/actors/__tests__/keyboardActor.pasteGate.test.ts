/**
 * A paste reaches the pane only when typing could: never behind the "close
 * this pane?" question, which holds every typed key back, and never into a
 * pane in copy mode or with a question over it, where a dropped image is
 * refused too.
 */

import { describe, expect, it, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { pasteBufferInto } from '../../../domain/commandHelpers';
import { TmuxOp } from '../../../domain/commands';
import type { AppMachineContext } from '../../types/context';
import {
  pasteFiles,
  pasteText,
  pressKey,
  sendCommands,
  spawnKeyboardActor,
} from './keyboardHarness';

const pendingClose = {
  op: TmuxOp.KillPane({ paneId: pid('%3') }),
} as unknown as AppMachineContext['pendingClose'];

const copyMode = {
  [pid('%3')]: { mode: 'copy' },
} as unknown as AppMachineContext['copyModeStates'];

describe('keyboardActor: a text paste meets the same gate as typing', () => {
  it('pastes nothing while the close question is up, as a typed key sends nothing', () => {
    const { events } = spawnKeyboardActor(pid('%3'), { pendingClose });
    events.length = 0;
    pressKey({ key: 'x' });
    pasteText('rm -rf build');
    expect(sendCommands(events)).toEqual([]);
  });

  it('uploads no pasted image while the close question is up', () => {
    const upload = vi.fn(async (image: File) => `/tmp/${image.name}`);
    const { events } = spawnKeyboardActor(pid('%3'), { pendingClose }, upload);
    events.length = 0;
    pasteFiles([new File(['image'], 'shot', { type: 'image/png' })]);
    expect(upload).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('pastes nothing into a pane in copy mode', () => {
    const { events } = spawnKeyboardActor(pid('%3'), { copyModeStates: copyMode });
    events.length = 0;
    pasteText('rm -rf build');
    expect(sendCommands(events)).toEqual([]);
  });

  it('pastes into the pane when nothing is in the way', () => {
    const { events } = spawnKeyboardActor(pid('%3'));
    events.length = 0;
    pasteText('make');
    expect(sendCommands(events)).toEqual([
      `set-buffer -b tmuxy-paste -- "make"\n${pasteBufferInto('%3')}`,
    ]);
  });
});
