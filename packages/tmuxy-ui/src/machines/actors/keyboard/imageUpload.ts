/**
 * Images on their way into a pane, however they came (a paste, a drop): what
 * is refused, the upload, the notices about it and the paste of the paths.
 * One batch uploads at a time.
 */

import type { AnyActorRef } from 'xstate';
import { TmuxOp } from '../../../domain/commands';
import type { PaneId } from '../../../domain/ids';
import { cancelScheduled, scheduleOnce } from '../../../infra/generation';
import { MAX_PASTED_IMAGES, PASTE_IMAGE_TYPES, UPLOAD_NOTICE_DELAY_MS } from '../../constants';
import type { ContextView } from '../../contextView';
import type { KeyContext } from '../../selectors/keyboard';

/** Stores one image on the tmux server's machine and answers its path. */
export type UploadImage = (file: File, signal: AbortSignal) => Promise<string>;

/** How the images came: each notice speaks of what the person did. */
export type ImageArrival = 'paste' | 'drop';

const WORDS: Record<ImageArrival, { done: string; verb: string; again: string }> = {
  paste: { done: 'pasted', verb: 'Paste', again: 'Paste again.' },
  drop: { done: 'dropped here', verb: 'Drop', again: 'Drop them again.' },
};

/**
 * Stores the image on the system clipboard and answers its path, or null
 * when it holds none: for the desktop app on Linux, whose paste event
 * carries no image (WebKitGTK).
 */
export type PasteClipboardImage = () => Promise<string | null>;

export interface ImageUploadDeps {
  parent: AnyActorRef;
  keys: ContextView<KeyContext>;
  uploadImage: UploadImage;
  pasteClipboardImage?: PasteClipboardImage;
}

/** Whether `paneId` can be handed text from outside the keyboard now. */
export function paneTakesImages(keys: KeyContext, paneId: PaneId): boolean {
  return !keys.paletteOpen && !keys.refusesPaste(paneId);
}

export function createImageUpload({
  parent,
  keys,
  uploadImage,
  pasteClipboardImage,
}: ImageUploadDeps) {
  let upload: AbortController | null = null;
  const say = (text: string) => parent.send({ type: 'NOTIFY', text });

  /** Upload `files`, which came by `arrival`, and paste their paths into `target`, that pane alone. */
  const send = (files: FileList, target: PaneId | null, arrival: ImageArrival) => {
    const images = Array.from(files);
    if (images.length === 0) return;
    const words = WORDS[arrival];
    if (!images.every((file) => PASTE_IMAGE_TYPES.includes(file.type))) {
      say(`Only PNG, JPEG, WebP and GIF images can be ${words.done}.`);
      return;
    }
    if (images.length > MAX_PASTED_IMAGES) {
      say(`${words.verb} at most ${MAX_PASTED_IMAGES} images at once.`);
      return;
    }
    store(images.length, target, arrival, (signal) => uploadInTurn(images, signal));
  };

  /**
   * Paste the system clipboard's image into `target`, when the paste event
   * brought no files: nothing happens where there is no such reader, or the
   * clipboard holds no image.
   */
  const sendClipboard = (target: PaneId | null) => {
    if (!pasteClipboardImage) return;
    const read = pasteClipboardImage;
    store(1, target, 'paste', async () => {
      const path = await read();
      return path === null ? [] : [path];
    });
  };

  /** Run `save`, one batch at a time, and paste the paths it answers into `target`. */
  const store = (
    count: number,
    target: PaneId | null,
    arrival: ImageArrival,
    save: (signal: AbortSignal) => Promise<string[]>,
  ) => {
    const { sessionName } = keys.get();
    if (!target || !paneTakesImages(keys.get(), target)) return;
    if (upload) {
      say('An image is already uploading.');
      return;
    }
    upload = new AbortController();
    const { signal } = upload;
    const endUploadNotice = noticeSlowUpload(parent, signal, count);
    void save(signal)
      .then(
        (paths) => {
          if (signal.aborted || paths.length === 0) return;
          if (keys.get().sessionName !== sessionName) {
            say(`Session changed while uploading. ${WORDS[arrival].again}`);
            return;
          }
          parent.send({
            type: 'DISPATCH_OP',
            op: TmuxOp.PasteText({ target, text: paths.join(' '), singlePane: true }),
          });
        },
        (error: unknown) => {
          if (!signal.aborted)
            say(error instanceof Error ? error.message : 'Could not upload the image.');
        },
      )
      .finally(() => {
        endUploadNotice();
        upload = null;
      });
  };

  /** The paths of `images`, uploaded one at a time: the server takes one a request. */
  const uploadInTurn = async (images: File[], signal: AbortSignal) => {
    const paths: string[] = [];
    for (const image of images) {
      signal.throwIfAborted();
      paths.push(await uploadImage(image, signal));
    }
    return paths;
  };

  return { send, sendClipboard, abort: () => upload?.abort() };
}

export type ImageUpload = ReturnType<typeof createImageUpload>;

/**
 * Say that the images are uploading, once it has taken long enough to
 * wonder about. The returned call, or an abort, ends it: no notice if it was
 * not said yet, and the one on screen taken down if it was.
 */
function noticeSlowUpload(parent: AnyActorRef, signal: AbortSignal, count: number) {
  const text = count === 1 ? 'Uploading the screenshot…' : `Uploading ${count} images…`;
  let said = false;
  const timer = {};
  scheduleOnce(timer, UPLOAD_NOTICE_DELAY_MS, () => {
    said = true;
    parent.send({ type: 'NOTIFY', text, kind: 'info', sticky: true });
  });
  const end = () => {
    signal.removeEventListener('abort', end);
    cancelScheduled(timer);
    if (said) parent.send({ type: 'WITHDRAW_NOTIFICATION', text });
    said = false;
  };
  signal.addEventListener('abort', end);
  return end;
}
