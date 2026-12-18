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
    // The uploads take as long as this test takes to answer them, so the
    // slow-upload notice may come and go: only what is pasted is read here.
    const pastes = () => events.filter((event) => event.type === 'DISPATCH_OP');
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    pasteFiles(names.map((name) => file('image/png', name)));
    for (const [index] of names.entries()) {
      await vi.waitFor(() => expect(waiting).toHaveLength(index + 1));
      expect(pastes()).toEqual([]);
      waiting[index]?.();
    }
    await vi.waitFor(() =>
      expect(pastes()).toEqual([pasted(names.map((name) => `/tmp/${name}`).join(' '))]),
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

describe('keyboardActor — a paste whose event carries no image (WebKitGTK)', () => {
  const spawn = (read = vi.fn(async (): Promise<string | null> => '/tmp/screenshot-a.png')) => {
    const upload = vi.fn(async (_image: File, _signal: AbortSignal) => '/tmp/uploaded');
    const handle = spawnKeyboardActor(pid('%3'), {}, upload, read);
    handle.events.length = 0;
    return { ...handle, read, upload };
  };

  it("pastes the path of the system clipboard's image into that pane alone", async () => {
    const { events, read, upload } = spawn();
    pasteFiles([]);
    await vi.waitFor(() =>
      expect(events).toEqual([
        {
          type: 'DISPATCH_OP',
          op: TmuxOp.PasteText({
            target: pid('%3'),
            text: '/tmp/screenshot-a.png',
            singlePane: true,
          }),
        },
      ]),
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
  });

  it('pastes text once and leaves the clipboard image alone', () => {
    const { events, read } = spawn();
    pasteText('ls');
    expect(sendCommands(events)).toEqual([
      `set-buffer -b tmuxy-paste -- "ls"\n${pasteBufferInto('%3')}`,
    ]);
    expect(read).not.toHaveBeenCalled();
  });

  it('uploads the files an event does carry, without reading the clipboard', async () => {
    const { events, read, upload } = spawn();
    pasteFiles([new File(['image'], 'shot', { type: 'image/png' })]);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it('pastes nothing and says nothing when the clipboard holds no image', async () => {
    const { events, read } = spawn(vi.fn(async () => null));
    pasteFiles([]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await new Promise((done) => setTimeout(done, 0));
    expect(events).toEqual([]);
  });

  it("says why when the clipboard's image is refused", async () => {
    const { events } = spawn(
      vi.fn(async () => {
        throw new Error('Paste a PNG, JPEG, WebP or GIF image.');
      }),
    );
    pasteFiles([]);
    await vi.waitFor(() =>
      expect(events).toEqual([{ type: 'NOTIFY', text: 'Paste a PNG, JPEG, WebP or GIF image.' }]),
    );
  });
});
