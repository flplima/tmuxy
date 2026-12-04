import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { pasteBufferInto } from '../../../domain/commandHelpers';
import { TmuxOp } from '../../../domain/commands';
import { pasteFiles, pasteText, sendCommands, spawnKeyboardActor } from './keyboardHarness';

describe('keyboardActor — paste', () => {
  let handle: ReturnType<typeof spawnKeyboardActor>;
  beforeEach(() => {
    handle = spawnKeyboardActor(pid('%3'));
    handle.events.length = 0;
  });
  afterEach(() => handle.actor.stop());

  it('sends nothing for a clipboard of nothing but controls', () => {
    pasteText('\x1b\x00\x07\x7f\u009b');
    expect(sendCommands(handle.events)).toEqual([]);
  });

  it('pastes the text a clipboard keeps once its controls are gone', () => {
    pasteText('\x1bok');
    expect(sendCommands(handle.events)).toEqual([
      `set-buffer -b tmuxy-paste -- "ok"\n${pasteBufferInto('%3')}`,
    ]);
  });
});

describe('keyboardActor — screenshot paste', () => {
  const file = (type: string) => new File(['image'], 'shot', { type });
  const spawn = () => {
    const upload = vi.fn(async () => '/tmp/shot.png');
    const handle = spawnKeyboardActor(pid('%3'), {}, upload);
    handle.events.length = 0;
    return { ...handle, upload };
  };

  it.each([
    ['one JPEG', ['image/jpeg']],
    ['two PNGs', ['image/png', 'image/png']],
  ])('refuses %s with a notice and uploads nothing', (_, types) => {
    const { events, upload } = spawn();
    pasteFiles(types.map(file));
    expect(events).toEqual([{ type: 'NOTIFY', text: 'Paste one PNG screenshot at a time.' }]);
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads one PNG and pastes its path into that pane alone', async () => {
    const { events, upload } = spawn();
    pasteFiles([file('image/png')]);
    await vi.waitFor(() =>
      expect(events).toEqual([
        {
          type: 'DISPATCH_OP',
          op: TmuxOp.PasteText({ target: pid('%3'), text: '/tmp/shot.png', singlePane: true }),
        },
      ]),
    );
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
