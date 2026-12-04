/**
 * The desktop app's image uploader: the shell's `paste_image` command gets
 * the image's bytes as the raw body and its type as a header, and the path
 * it answers is what gets pasted; a refusal's words reach the user.
 */
import { describe, it, expect, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const { desktopPasteClipboardImage, desktopPasteImage } = await import('../desktopPasteImage');

const BYTES = [0x89, 0x50, 0x4e, 0x47];

/** jsdom's File cannot be read: a pasted file with the reading a browser gives. */
const image = () =>
  Object.assign(new File([new Uint8Array(BYTES)], 'shot.png', { type: 'image/png' }), {
    arrayBuffer: () => Promise.resolve(new Uint8Array(BYTES).buffer),
  });
new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'shot.png', { type: 'image/png' });

describe('desktopPasteImage', () => {
  it('sends the bytes and type to paste_image and answers its path', async () => {
    invoke.mockResolvedValueOnce('/tmp/tmuxy-paste-x/screenshot-1.png');

    const path = await desktopPasteImage(image(), new AbortController().signal);

    expect(path).toBe('/tmp/tmuxy-paste-x/screenshot-1.png');
    expect(invoke).toHaveBeenCalledWith('paste_image', new Uint8Array(BYTES), {
      headers: { 'Tmuxy-Image-Type': 'image/png' },
    });
  });

  it("rejects with the command's own words when it refuses", async () => {
    invoke.mockRejectedValueOnce({
      error: 'Image paste requires a local tmux server.',
      kind: 'unavailable',
    });

    await expect(desktopPasteImage(image(), new AbortController().signal)).rejects.toThrow(
      'Image paste requires a local tmux server.',
    );
  });
});

describe('desktopPasteClipboardImage', () => {
  it('asks paste_clipboard_image and answers its path, or null for no image', async () => {
    invoke.mockResolvedValueOnce('/tmp/tmuxy-paste-x/screenshot-2.png').mockResolvedValueOnce(null);

    expect(await desktopPasteClipboardImage()).toBe('/tmp/tmuxy-paste-x/screenshot-2.png');
    expect(await desktopPasteClipboardImage()).toBeNull();
    expect(invoke).toHaveBeenLastCalledWith('paste_clipboard_image', {});
  });

  it("rejects with the command's own words when it refuses", async () => {
    invoke.mockRejectedValueOnce({ error: 'The image exceeds the 10 MiB upload limit.' });

    await expect(desktopPasteClipboardImage()).rejects.toThrow(
      'The image exceeds the 10 MiB upload limit.',
    );
  });
});
