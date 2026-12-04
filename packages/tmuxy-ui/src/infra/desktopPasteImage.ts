import { desktopInvoke } from './desktop';

/**
 * `uploadPasteImage` for the desktop app, which has no HTTP server: the
 * shell's `paste_image` command (`tmuxy-tauri-app/src/commands/paste_image.rs`)
 * takes the bytes as the invoke's raw body and answers the saved path. The
 * type goes in a header of its own: the IPC sets `Content-Type` to its body's.
 */
export async function desktopPasteImage(image: File, signal: AbortSignal): Promise<string> {
  const bytes = new Uint8Array(await image.arrayBuffer());
  signal.throwIfAborted();
  try {
    return await desktopInvoke<string>('paste_image', bytes, {
      headers: { 'Tmuxy-Image-Type': image.type },
    });
  } catch (error: unknown) {
    throw refusal(error);
  }
}

/**
 * The system clipboard's image, saved by the shell's `paste_clipboard_image`
 * command, and its path; null when the clipboard holds no image. For a paste
 * whose event carries no file: WebKitGTK's never carries the clipboard's.
 */
export async function desktopPasteClipboardImage(): Promise<string | null> {
  try {
    return await desktopInvoke<string | null>('paste_clipboard_image');
  } catch (error: unknown) {
    throw refusal(error);
  }
}

/** The command's own words for why it refused, or a general one. */
function refusal(error: unknown): Error {
  const refused =
    typeof error === 'object' && error !== null && 'error' in error ? error.error : undefined;
  return new Error(typeof refused === 'string' ? refused : 'Could not save the image.');
}
