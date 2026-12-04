/**
 * Copy on select, as the Claude Code TUI does it: the mouse release that
 * ends a selection over terminal text puts that text on the clipboard at
 * once and says in the snackbar how many characters went — the notice is the
 * sign, the selection does not blink. The selection stays on screen; the next
 * key clears it (keyboardActor) and is processed as typed. A release that leaves the same text selected — a click
 * inside it, a drag that ends where it began — copies nothing twice.
 */

import type { AnyActorRef } from 'xstate';
import {
  focusKeyboardInput,
  getMobileInput,
  touchIsPrimary,
  setKeyboardInputTarget,
  setupMobileKeyboard,
} from '../../../infra/dom/mobileKeyboard';
import { flashCopiedRange } from '../../../infra/dom/copyFlash';
import {
  hasNativeSelection,
  terminalSelection,
  terminalTextOf,
} from '../../../infra/dom/nativeSelection';
import { getLatches, pressKey } from '../../../infra/dom/keyLatch';
import { noteFocus } from '../../../infra/dom/chromeTab';
import { PANE_SURFACE } from '../../../infra/dom/terminalDom';
import { copiedMessage, copyAndSay, type CopyNotice } from '../../../infra/clipboard';
import { isModelPaneId, realId, type PaneId } from '../../../domain/ids';
import { TmuxOp } from '../../../domain/commands';
import { withoutControls } from '../../../domain/textEscapes';
import { isRealFormControl } from './keyFormatting';
import { claimTypedText } from './modalAndCopyKeys';
import { MAX_PASTED_IMAGES, PASTE_IMAGE_TYPES, UPLOAD_NOTICE_DELAY_MS } from '../../constants';
import { cancelScheduled, scheduleOnce } from '../../../infra/generation';
import type { ContextView } from '../../contextView';
import { overlayPaneId, ownerIsDrawn, type KeyContext } from '../../selectors/keyboard';

/** The pane the hidden input types into: the float or dock holding the keyboard, else the active one. */
function inputPaneId(keys: KeyContext): PaneId | null {
  return overlayPaneId(keys.owner) ?? keys.activePaneId;
}

export interface ImeClipboardDeps {
  parent: AnyActorRef;
  keys: ContextView<KeyContext>;
  uploadImage?: (file: File, signal: AbortSignal) => Promise<string>;
}

export function setupImeClipboardAndFocusListeners(deps: ImeClipboardDeps) {
  let isComposing = false;
  let compositionTarget: string | null = null;
  let keyboardFocusEstablished = false;

  const syncKeyboardInputTarget = () => {
    const currentPane = inputPaneId(deps.keys.get());
    setKeyboardInputTarget(currentPane);
    if (document.activeElement === getMobileInput()) {
      keyboardFocusEstablished = true;
      return;
    }
    const target = realId(currentPane);
    if (!touchIsPrimary() && !keyboardFocusEstablished && target !== null && nothingFocused()) {
      focusKeyboardInput(target);
      keyboardFocusEstablished = true;
    }
  };

  /** No element holds the focus: the body, the root, or nothing at all. */
  const nothingFocused = () => {
    const active = document.activeElement;
    return active === null || active === document.body || active === document.documentElement;
  };

  /**
   * The page got the focus with no pane asked for it: a reload, a switch back
   * to the tab, a return to the window. The browser restores whatever element
   * it last had, which may be the body or a chrome control after a re-render
   * dropped the hidden input — and a keystroke from there is typed into
   * nothing. Unless a form control, a frame or the tree holds the focus, the
   * hidden input takes it for the active pane, so typing works at once.
   */
  const reclaimKeyboard = () => {
    if (touchIsPrimary() || primaryPointerDown || hasNativeSelection()) return;
    if (ownerIsDrawn(deps.keys.get().owner)) return;
    // The palette's box holds the keyboard while it is open: giving it to a
    // pane's input would have what is typed, a composition above all, land
    // in the pane the palette is drawn over.
    if (deps.keys.get().paletteOpen) return;
    const active = document.activeElement as HTMLElement | null;
    if (active === getMobileInput()) return;
    if (isRealFormControl(active) || active?.tagName === 'IFRAME') return;
    const paneId = realId(inputPaneId(deps.keys.get()));
    if (paneId === null) return;
    focusKeyboardInput(paneId);
    keyboardFocusEstablished = true;
  };
  const handleVisible = () => {
    if (document.visibilityState === 'visible') reclaimKeyboard();
  };

  const cleanupKeyboardInput = setupMobileKeyboard((typed, paneId) => {
    if (!deps.keys.get().enabled || ownerIsDrawn(deps.keys.get().owner)) return;
    let text = claimTypedText(typed, deps.parent, deps.keys.get());
    if (!text) return;
    if (getLatches().ctrl !== 'off' || getLatches().alt !== 'off') {
      const [first, ...rest] = [...text];
      if (first) pressKey(first);
      text = rest.join('');
      if (!text) return;
    }
    const textTarget =
      paneId === null ? deps.keys.get().target : (realId(paneId) ?? deps.keys.get().sessionName);
    deps.parent.send({ type: 'DISPATCH_OP', op: TmuxOp.SendText({ target: textTarget, text }) });
  });

  const handleCompositionStart = (event: CompositionEvent) => {
    if (isRealFormControl(event.target)) {
      isComposing = false;
      compositionTarget = null;
      return;
    }
    isComposing = true;
    compositionTarget = deps.keys.get().target;
  };

  const handleCompositionEnd = (event: CompositionEvent) => {
    isComposing = false;
    if (isRealFormControl(event.target)) {
      compositionTarget = null;
      return;
    }
    const target = compositionTarget ?? deps.keys.get().target;
    compositionTarget = null;
    if (!deps.keys.get().enabled) return;
    if (event.target === getMobileInput()) return;

    const composedText = claimTypedText(event.data ?? '', deps.parent, deps.keys.get());
    if (!composedText) return;
    deps.parent.send({
      type: 'DISPATCH_OP',
      op: TmuxOp.SendText({ target, text: composedText }),
    });
  };

  const handlePaste = (event: ClipboardEvent) => {
    const keys = deps.keys.get();
    if (!keys.enabled) return;
    if (isRealFormControl(event.target)) return;
    event.preventDefault();
    // Filtered here as well as in the command: a clipboard of nothing but
    // controls is no paste at all, rather than an empty command.
    const text = withoutControls(event.clipboardData?.getData('text/plain') ?? '');
    if (text) {
      pasteText(keys.target, text);
      return;
    }
    if (event.clipboardData) handleImagePaste(event.clipboardData.files, keys);
  };

  const handleImagePaste = (files: FileList, keys: KeyContext) => {
    const { uploadImage } = deps;
    if (!uploadImage) return;
    const images = Array.from(files);
    if (images.length === 0) return;
    if (!images.every((file) => PASTE_IMAGE_TYPES.includes(file.type))) {
      say({ text: 'Only PNG, JPEG, WebP and GIF images can be pasted.' });
      return;
    }
    if (images.length > MAX_PASTED_IMAGES) {
      say({ text: `Paste at most ${MAX_PASTED_IMAGES} images at once.` });
      return;
    }
    const target = realId(keys.focusPaneId);
    if (!target || keys.ask || keys.copy?.mode === 'copy' || keys.paletteOpen) return;
    if (upload) {
      say({ text: 'An image is already uploading.' });
      return;
    }
    upload = new AbortController();
    const { signal } = upload;
    const endUploadNotice = noticeSlowUpload(signal, images.length);
    void uploadInTurn(uploadImage, images, signal)
      .then(
        (paths) => {
          if (signal.aborted) return;
          if (deps.keys.get().sessionName !== keys.sessionName) {
            say({ text: 'Session changed while uploading. Paste again.' });
            return;
          }
          deps.parent.send({
            type: 'DISPATCH_OP',
            op: TmuxOp.PasteText({ target, text: paths.join(' '), singlePane: true }),
          });
        },
        (error: unknown) => {
          if (!signal.aborted)
            say({ text: error instanceof Error ? error.message : 'Could not upload the image.' });
        },
      )
      .finally(() => {
        endUploadNotice();
        upload = null;
      });
  };

  /** The paths of `images`, uploaded one at a time: the server takes one a request. */
  const uploadInTurn = async (
    uploadImage: NonNullable<ImeClipboardDeps['uploadImage']>,
    images: File[],
    signal: AbortSignal,
  ) => {
    const paths: string[] = [];
    for (const image of images) {
      signal.throwIfAborted();
      paths.push(await uploadImage(image, signal));
    }
    return paths;
  };

  /**
   * Say that the paste is uploading, once it has taken long enough to
   * wonder about. The returned call, or an abort, ends it: no notice if it was
   * not said yet, and the one on screen taken down if it was.
   */
  const noticeSlowUpload = (signal: AbortSignal, count: number) => {
    const text = count === 1 ? 'Uploading the screenshot…' : `Uploading ${count} images…`;
    let said = false;
    const timer = {};
    scheduleOnce(timer, UPLOAD_NOTICE_DELAY_MS, () => {
      said = true;
      deps.parent.send({ type: 'NOTIFY', text, kind: 'info', sticky: true });
    });
    const end = () => {
      signal.removeEventListener('abort', end);
      cancelScheduled(timer);
      if (said) deps.parent.send({ type: 'WITHDRAW_NOTIFICATION', text });
      said = false;
    };
    signal.addEventListener('abort', end);
    return end;
  };

  let upload: AbortController | null = null;
  const pasteText = (target: string, text: string) => {
    deps.parent.send({ type: 'DISPATCH_OP', op: TmuxOp.PasteText({ target, text }) });
  };
  const say = (notice: CopyNotice) => deps.parent.send({ type: 'NOTIFY', ...notice });

  /**
   * The browser's own copy of a selection over terminal text (Cmd+C, the Edit
   * menu): the text as the terminal holds it, the copied cells blink, and the
   * same "Copied N characters" every other copy says.
   */
  const handleCopy = (event: ClipboardEvent) => {
    // A copy the app made (copyAndSay) has already put its own text on the event.
    if (event.defaultPrevented || !event.clipboardData) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const text = terminalTextOf(range);
    if (text === null) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', text);
    flashCopiedRange(range);
    say({ kind: 'info', text: copiedMessage(text) });
  };

  /** Copy a selection by key (copy mode's `y`, Cmd+C) and say how much went. */
  const copySelection = (text: string) => void copyAndSay(text, null, say);

  // What the last release copied, so the same selection is not copied again
  // until it has gone and come back.
  let copiedOnSelect: string | null = null;
  const copyOnSelect = () => {
    if (!deps.keys.get().enabled || touchIsPrimary()) return;
    const selected = terminalSelection();
    if (!selected) {
      copiedOnSelect = null;
      return;
    }
    if (selected.text === copiedOnSelect) return;
    const { text } = selected;
    copiedOnSelect = text;
    void copyAndSay(text, null, say).then((copied) => {
      // Nothing was copied, so the same selection released again tries again.
      if (!copied && copiedOnSelect === text) copiedOnSelect = null;
    });
  };
  const handleMouseUp = (event: MouseEvent) => {
    if (event.button !== 0) return;
    copyOnSelect();
  };
  // The selection going — a key cleared it, a click collapsed it — frees the
  // same text to be copied again when it is selected again.
  const handleSelectionChange = () => {
    if (copiedOnSelect !== null && !hasNativeSelection()) copiedOnSelect = null;
  };

  const restoreKeyboardFocus = (byPointer: boolean) => {
    if (touchIsPrimary() || hasNativeSelection()) return;
    const active = document.activeElement as HTMLElement | null;
    if (byPointer && active?.matches?.('[role="tab"], [role="tablist"]')) {
      const paneId = realId(deps.keys.get().activePaneId);
      if (paneId === null) return;
      focusKeyboardInput(paneId);
      keyboardFocusEstablished = true;
      return;
    }
    const pane = active?.closest?.(
      byPointer ? '[data-pane-id][tabindex]' : PANE_SURFACE,
    ) as HTMLElement | null;
    if (!pane || pane !== active) return;
    const paneId = realId(isModelPaneId(pane.dataset.paneId) ? pane.dataset.paneId : null);
    if (paneId === null) return;
    focusKeyboardInput(paneId);
    keyboardFocusEstablished = true;
  };

  let primaryPointerDown = false;
  const handlePointerDown = (event: PointerEvent) => {
    if (event.button === 0) primaryPointerDown = true;
  };
  const handlePointerCancel = () => {
    primaryPointerDown = false;
  };
  const handleFocusIn = (event: FocusEvent) => {
    noteFocus(event.target, primaryPointerDown);
    if (!primaryPointerDown) restoreKeyboardFocus(false);
  };
  const handlePointerUp = () => {
    primaryPointerDown = false;
    restoreKeyboardFocus(true);
  };

  window.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('pointercancel', handlePointerCancel);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('focusin', handleFocusIn);
  window.addEventListener('focus', reclaimKeyboard);
  document.addEventListener('visibilitychange', handleVisible);
  window.addEventListener('compositionstart', handleCompositionStart);
  window.addEventListener('compositionend', handleCompositionEnd);
  window.addEventListener('paste', handlePaste);
  window.addEventListener('copy', handleCopy);
  window.addEventListener('mouseup', handleMouseUp);
  document.addEventListener('selectionchange', handleSelectionChange);

  const cleanup = () => {
    upload?.abort();
    cleanupKeyboardInput();
    window.removeEventListener('focusin', handleFocusIn);
    window.removeEventListener('focus', reclaimKeyboard);
    document.removeEventListener('visibilitychange', handleVisible);
    window.removeEventListener('pointerup', handlePointerUp);
    window.removeEventListener('pointerdown', handlePointerDown, true);
    window.removeEventListener('pointercancel', handlePointerCancel);
    window.removeEventListener('compositionstart', handleCompositionStart);
    window.removeEventListener('compositionend', handleCompositionEnd);
    window.removeEventListener('paste', handlePaste);
    window.removeEventListener('copy', handleCopy);
    window.removeEventListener('mouseup', handleMouseUp);
    document.removeEventListener('selectionchange', handleSelectionChange);
  };

  return {
    isComposing: () => isComposing,
    copySelection,
    /** A key cleared the selection: the same text copies again when selected again. */
    noteSelectionCleared: () => {
      copiedOnSelect = null;
    },
    syncKeyboardInputTarget,
    cleanup,
  };
}
