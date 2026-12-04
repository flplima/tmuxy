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
    const refused =
      typeof error === 'object' && error !== null && 'error' in error ? error.error : undefined;
    throw new Error(typeof refused === 'string' ? refused : 'Could not save the image.');
  }
}
