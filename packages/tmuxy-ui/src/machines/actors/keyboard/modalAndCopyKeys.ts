/**
 * Modal / copy-mode / ask-overlay key classification for keyboardActor: each
 * key becomes the event of the slice it belongs to, which decides what it
 * does. What stays here is what must happen inside the key's own event: the
 * `preventDefault`, and the copy a browser only allows from a user gesture.
 */

import type { AnyActorRef } from 'xstate';
import { extractSelectedText } from '../../../domain/copyMode';
import { ownerIsDrawn, type KeyContext } from '../../selectors/keyboard';
import { focusGuiWindow, newGuiWindow } from '../../../infra/guiWindows';
import { isTauri } from '../../../infra/platform';
import { isReplayedPreviewKey } from '../../../infra/dom/replayedKeys';
import { hasNativeSelection } from '../../../infra/dom/nativeSelection';
import { isModifierOnlyKey, windowShortcut } from './keyFormatting';
import { copyPageSelection } from '../../../infra/clipboard';

/**
 * `true` when the keydown has been handled here and must not go on to the
 * prefix, key-table, root or send-keys dispatch.
 */
export function handleModalOrCopyKeyDown(
  event: KeyboardEvent,
  parent: AnyActorRef,
  state: {
    keys: KeyContext;
    prefixActive: boolean;
    /** Copies a client-drawn selection and says how many characters went. */
    copySelection: (text: string) => void;
  },
): boolean {
  const { keys, prefixActive, copySelection } = state;

  const replayed = isReplayedPreviewKey(event);

  // Font size shortcuts (CmdOrCtrl + = / + / - / 0)
  if (!replayed && (event.ctrlKey || event.metaKey) && !event.altKey) {
    if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      parent.send({ type: 'INCREASE_FONT_SIZE' });
      return true;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      parent.send({ type: 'DECREASE_FONT_SIZE' });
      return true;
    }
    if (event.key === '0' && event.metaKey) {
      event.preventDefault();
      parent.send({ type: 'RESET_FONT_SIZE' });
      return true;
    }
  }

  // Desktop app OS windows: Cmd+N and Cmd+1…9 on Mac, Ctrl+Shift+N and Ctrl+Shift+1…9 elsewhere.
  // Only from the user's real keyboard — never a synthetic or preview-replayed event.
  if (isTauri() && event.isTrusted !== false && !replayed && windowShortcut(event)) {
    const digit = /^Digit([1-9])$/.exec(event.code);
    if (digit) {
      event.preventDefault();
      focusGuiWindow(Number(digit[1]));
      return true;
    }
    if (event.code === 'KeyN') {
      event.preventDefault();
      newGuiWindow();
      return true;
    }
  }

  // The close confirmation: Enter closes, Escape keeps, and nothing typed
  // meanwhile reaches the pane behind the question, a Ctrl+C least of all.
  // A chord keeps its default, so the browser's own shortcuts still work. A
  // held Enter is the one that asked (the command prompt's), not an answer.
  if (keys.closePending) {
    if (event.ctrlKey || event.metaKey || event.altKey) return true;
    event.preventDefault();
    if (event.key === 'Enter' && !event.repeat) parent.send({ type: 'CONFIRM_CLOSE' });
    else if (event.key === 'Escape') parent.send({ type: 'CANCEL_CLOSE' });
    return true;
  }

  // The Customize panel: the browser moves focus and presses its buttons,
  // and the panel closes itself on Escape; nothing typed reaches a pane.
  if (keys.customizeOpen && !prefixActive) return true;

  // Modal keys view (`prefix ?`)
  if (keys.keysViewOpen && !event.ctrlKey && !event.metaKey && !event.altKey && !prefixActive) {
    event.preventDefault();
    if (event.key === 'Escape' || event.key === 'q') {
      parent.send({ type: 'TOGGLE_KEYS_VIEW' });
    }
    return true;
  }

  const activeCopyState = keys.copy;
  const scrollbackPane = keys.focusPaneId;
  const copyModeActive = activeCopyState?.mode === 'copy' && !activeCopyState.copiedAt;
  const scrollModePane = activeCopyState?.mode === 'scroll' ? scrollbackPane : null;

  // Cmd+Enter / Ctrl+Enter: allow every send pending on screen. Only from the
  // user's own keyboard: a chord a script dispatched (a preview page's
  // replayed key, say) is not the user saying yes to every pane.
  if (
    event.isTrusted !== false &&
    (event.metaKey || event.ctrlKey) &&
    event.key === 'Enter' &&
    !event.altKey &&
    keys.sendPendingOnScreen
  ) {
    event.preventDefault();
    parent.send({ type: 'ANSWER_VISIBLE_ASKS', answer: 'yes' });
    return true;
  }

  // A question on the pane holding the keyboard takes its plain keys (the ask
  // slice decides what each means). An offer only claims Enter and Escape: any
  // other key declines it and goes on to the pane as typed.
  const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
  if (keys.ask && keys.focusPaneId && plainKey) {
    parent.send({ type: 'ASK_KEY', paneId: keys.focusPaneId, key: event.key });
    if (keys.ask.kind !== 'offer' || event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      return true;
    }
  }

  if (!replayed && scrollbackPane && windowShortcut(event) && event.code === 'KeyA') {
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    parent.send({ type: 'SELECT_ALL_SCROLLBACK', paneId: scrollbackPane });
    return true;
  }

  if (
    !replayed &&
    windowShortcut(event) &&
    event.code === 'KeyC' &&
    !copyModeActive &&
    activeCopyState?.selectionMode &&
    activeCopyState.selectionAnchor
  ) {
    event.preventDefault();
    copySelection(extractSelectedText(activeCopyState));
    parent.send({ type: 'COPY_SELECTION' });
    return true;
  }

  // Cmd+C / Ctrl+C: copy selection or send SIGINT
  if ((event.ctrlKey || event.metaKey) && event.key === 'c') {
    if (ownerIsDrawn(keys.owner)) {
      event.preventDefault();
      return true;
    }
    if (copyModeActive) {
      if (activeCopyState?.selectionMode && activeCopyState?.selectionAnchor) {
        event.preventDefault();
        copySelection(extractSelectedText(activeCopyState));
      }
    } else if (event.metaKey && hasNativeSelection()) {
      event.preventDefault();
      copyPageSelection();
      return true;
    } else {
      event.preventDefault();
    }
    // Ctrl's, not Cmd's: only the interrupt key may end a shell at an empty prompt.
    parent.send({ type: 'COPY_SELECTION', ctrlKey: event.ctrlKey && !event.metaKey });
    return true;
  }

  if (scrollModePane && !isModifierOnlyKey(event.key)) {
    parent.send({ type: 'EXIT_SCROLL_MODE', paneId: scrollModePane });
    if (event.key === 'Escape') {
      event.preventDefault();
      return true;
    }
  }

  if (copyModeActive) {
    event.preventDefault();
    // While the search prompt is open its Enter runs the search; it yanks nothing.
    if ((event.key === 'y' || event.key === 'Enter') && !activeCopyState?.search?.prompt) {
      if (activeCopyState?.selectionMode && activeCopyState?.selectionAnchor) {
        copySelection(extractSelectedText(activeCopyState));
      }
    }
    parent.send({
      type: 'COPY_MODE_KEY',
      key: event.key,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
    });
    return true;
  }

  return false;
}

/**
 * Text typed without a keydown to claim it — a phone keyboard's letters
 * reach the hidden input as `input` events, an IME commits a composition —
 * meets a question as the same keys pressed would (above): a send's or a
 * question's buttons take each character (a digit moves the highlight), and
 * an offer is declined by it. The close confirmation takes nothing typed,
 * and an open scroll view closes, the text going on to the prompt.
 * Returns what of the text still goes to the pane.
 */
export function claimTypedText(text: string, parent: AnyActorRef, keys: KeyContext): string {
  if (keys.closePending) return '';
  const paneId = keys.focusPaneId;
  if (keys.ask && paneId) {
    if (keys.ask.kind === 'offer') {
      parent.send({ type: 'ASK_KEY', paneId, key: text });
      return text;
    }
    for (const key of text) parent.send({ type: 'ASK_KEY', paneId, key });
    return '';
  }
  if (paneId && keys.copy?.mode === 'scroll') parent.send({ type: 'EXIT_SCROLL_MODE', paneId });
  return text;
}
