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

describe('keyboardActor — image paste', () => {
  const file = (type: string, name = 'shot') => new File(['image'], name, { type });
  const spawn = (
    upload = vi.fn(async (image: File, _signal: AbortSignal) => `/tmp/${image.name}`),
  ) => {
    const handle = spawnKeyboardActor(pid('%3'), {}, upload);
    handle.events.length = 0;
    return { ...handle, upload };
  };
  const pasted = (text: string) => ({
    type: 'DISPATCH_OP',
    op: TmuxOp.PasteText({ target: pid('%3'), text, singlePane: true }),
  });
  const wrongType = 'Only PNG, JPEG, WebP and GIF images can be pasted.';

  it.each([
    ['an SVG', ['image/svg+xml'], wrongType],
    ['a PDF beside a PNG', ['image/png', 'application/pdf'], wrongType],
    ['a HEIC photo', ['image/heic'], wrongType],
    ['nine images', Array(9).fill('image/png'), 'Paste at most 8 images at once.'],
  ])('refuses %s with a notice and uploads nothing', (_, types, text) => {
    const { events, upload } = spawn();
    pasteFiles(types.map((type) => file(type)));
    expect(events).toEqual([{ type: 'NOTIFY', text }]);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])(
    'uploads one %s and pastes its path into that pane alone',
    async (type) => {
      const { events, upload } = spawn();
      pasteFiles([file(type)]);
      await vi.waitFor(() => expect(events).toEqual([pasted('/tmp/shot')]));
      expect(upload).toHaveBeenCalledTimes(1);
    },
  );

  it('uploads eight images one after another and pastes their paths at once, in order', async () => {
    const waiting: Array<() => void> = [];
    const { events, upload } = spawn(
      vi.fn(
        (image: File) =>
          new Promise<string>((done) => waiting.push(() => done(`/tmp/${image.name}`))),
      ),
    );
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    pasteFiles(names.map((name) => file('image/png', name)));
    for (const [index] of names.entries()) {
      await vi.waitFor(() => expect(waiting).toHaveLength(index + 1));
      expect(events).toEqual([]);
      waiting[index]?.();
    }
    await vi.waitFor(() =>
      expect(events).toEqual([pasted(names.map((name) => `/tmp/${name}`).join(' '))]),
    );
    expect(upload).toHaveBeenCalledTimes(8);
  });

  it('pastes nothing when one upload of a batch fails, and says why', async () => {
    const { events, upload } = spawn(
      vi.fn(async (image: File) => {
        if (image.name === 'b') throw new Error('The image exceeds the 10 MiB upload limit.');
        return `/tmp/${image.name}`;
      }),
    );
    pasteFiles(['a', 'b', 'c'].map((name) => file('image/png', name)));
    await vi.waitFor(() =>
      expect(events).toEqual([
        { type: 'NOTIFY', text: 'The image exceeds the 10 MiB upload limit.' },
      ]),
    );
    expect(upload).toHaveBeenCalledTimes(2);
  });
});
