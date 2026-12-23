import type { PaneId } from '../../domain/ids';
import { cancelScheduled, scheduleOnce } from '../generation';
import { setImeComposition } from './imeComposition';
import { PANE_SURFACE, TERMINAL_CURSOR, dot } from './terminalDom';
/**
 * The hidden text input that desktop IMEs and touch keyboards type into.
 *
 * Ownership:
 *  - keyboardActor calls setupMobileKeyboard() at startup to register a handler for
 *    typed characters (input events). It also calls getMobileInput() to identify
 *    the element in keydown so it can skip printable chars already handled here.
 *  - usePaneTouch calls focusMobileInput(paneId) on a tap on another pane, so an
 *    open keyboard follows it, toggleMobileKeyboard() on a tap on the pane
 *    that has it, and raiseMobileKeyboard() on a tap on the phone's side pane;
 *    the key row's ⌨ key calls toggleMobileKeyboard() too.
 *
 * Key event routing:
 *  - Special keys (Backspace, Enter, arrows, Escape) fire reliable keydown events
 *    that bubble to window and are handled by keyboardActor's existing keydown listener.
 *  - Printable characters and finalized IME compositions arrive through `input` or
 *    `compositionend` events and are forwarded through the registered callback,
 *    which gives a question over the pane its say first, as a keydown would
 *    (`claimTypedText`, machines/actors/keyboard/modalAndCopyKeys.ts).
 *  - keyboardActor skips printable keydowns from this input so text is sent once.
 *  - Text already sent stays in the field until typing pauses. iOS queues fast
 *    keystrokes, and writing `value` between two of them drops the rest of the
 *    queue: their keydowns arrive, their `input` events never do.
 */

let input: HTMLInputElement | null = null;
let activePaneId: PaneId | null = null;
let onText: ((text: string, paneId: PaneId | null) => void) | null = null;
let handlerOwner: symbol | null = null;
let isComposing = false;
let compositionPaneId: PaneId | null = null;
let suppressCommittedText: string | null = null;
let clearSuppressionTimer: number | null = null;
let keyboardTarget = '';
/** What the field still holds of text that has gone to the pane. */
let sentText = '';

const FIELD_CLEAR = {};
/** Longer than the gap between queued keystrokes, shorter than one between typed keys. */
const FIELD_CLEAR_MS = 100;

function clearField(): void {
  cancelScheduled(FIELD_CLEAR);
  sentText = '';
  if (input) input.value = '';
}

/** Clear the field once no key has come for a moment and nothing is being composed. */
function clearFieldWhenIdle(): void {
  scheduleOnce(FIELD_CLEAR, FIELD_CLEAR_MS, () => {
    if (!isComposing) clearField();
  });
}

/** Where the text not yet sent starts in the field. */
function unsentStart(field: HTMLInputElement): number {
  return field.value.startsWith(sentText) ? sentText.length : 0;
}

function previewSelection(field: HTMLInputElement) {
  if (!isComposing || !compositionPaneId || document.activeElement !== field) return;
  const start = unsentStart(field);
  const text = field.value.slice(start);
  const caret = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd;
  const offset = caret === null ? text.length : Math.max(0, caret - start);
  setImeComposition(text ? { paneId: compositionPaneId, text, offset } : null);
}

function stopSuppressing(): void {
  suppressCommittedText = null;
  if (clearSuppressionTimer === null) return;
  window.clearTimeout(clearSuppressionTimer);
  clearSuppressionTimer = null;
}

function commitComposition(field: HTMLInputElement, event: CompositionEvent): void {
  setImeComposition(null);
  isComposing = false;
  const targetPaneId = compositionPaneId ?? activePaneId;
  compositionPaneId = null;
  if (event.data && onText) {
    onText(event.data, targetPaneId);
    suppressCommittedText = event.data;
    clearSuppressionTimer = window.setTimeout(() => {
      suppressCommittedText = null;
      clearSuppressionTimer = null;
    }, 0);
  }
  sentText = field.value;
  clearFieldWhenIdle();
}

function forwardInput(field: HTMLInputElement, event: InputEvent): void {
  if (event.isComposing || isComposing) {
    previewSelection(field);
    return;
  }
  const { inputType } = event;
  const text = event.data ?? field.value.slice(unsentStart(field));
  if ((inputType === 'insertText' || inputType === 'insertReplacementText') && text && onText) {
    if (text === suppressCommittedText) stopSuppressing();
    else onText(text, activePaneId);
  }
  sentText = field.value;
  clearFieldWhenIdle();
}

function inputAriaLabel(paneId: PaneId | null): string {
  return paneId ? `Terminal input, pane ${paneId}` : 'Terminal input';
}

function ensureInput(): HTMLInputElement {
  if (!input) {
    input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('inputmode', 'text');
    // Focused by the app, never by Tab: the page's tab order is the chrome's.
    input.tabIndex = -1;
    input.setAttribute('aria-label', inputAriaLabel(activePaneId));
    input.autocomplete = 'off';
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.spellcheck = false;
    input.dataset.keyboardTarget = keyboardTarget;
    Object.assign(input.style, {
      // iOS zooms the page into a field under 16px that takes the focus,
      // and the page could stay zoomed, the key row cut off.
      fontSize: '16px',
      position: 'fixed',
      opacity: '0',
      pointerEvents: 'none',
      padding: '0',
      border: '0',
      width: '1px',
      height: '1px',
      top: '-100px',
      left: '-100px',
    });

    input.addEventListener('compositionstart', () => {
      isComposing = true;
      compositionPaneId = activePaneId;
      stopSuppressing();
    });

    const field = input;
    field.addEventListener('keydown', () => {
      if (sentText) clearFieldWhenIdle();
    });
    const followSelection = () => previewSelection(field);
    field.addEventListener('selectionchange', followSelection);
    field.addEventListener('blur', () => setImeComposition(null));

    field.addEventListener('compositionend', (event) => commitComposition(field, event));
    field.addEventListener('input', (event) => forwardInput(field, event as InputEvent));

    document.body.appendChild(input);
  }
  return input;
}

export function isTouchDevice(): boolean {
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

/**
 * Touch is how this device is mainly used: a phone or a tablet, whose primary
 * pointer is coarse (the phone layout's own test, infra/dom/phoneLayout.ts). A
 * touchscreen laptop, or a desktop with a touch display or a pen, reports
 * touch points too, but its primary pointer is the mouse: there the app takes
 * the keyboard for the active pane as on any desktop.
 */
export function touchIsPrimary(): boolean {
  if (typeof window.matchMedia !== 'function') return isTouchDevice();
  return window.matchMedia('(pointer: coarse)').matches;
}

export function setupMobileKeyboard(
  handler: (text: string, paneId: PaneId | null) => void,
): () => void {
  const owner = Symbol();
  handlerOwner = owner;
  onText = handler;
  ensureInput();
  return () => {
    if (handlerOwner !== owner) return;
    setImeComposition(null);
    handlerOwner = null;
    onText = null;
    activePaneId = null;
    isComposing = false;
    compositionPaneId = null;
    stopSuppressing();
    clearField();
    if (input) {
      input.setAttribute('aria-label', inputAriaLabel(null));
      input.blur();
    }
  };
}

export function getMobileInput(): HTMLInputElement | null {
  return input;
}

export function setKeyboardInputTarget(paneId: PaneId | null): void {
  activePaneId = paneId;
  if (input) input.setAttribute('aria-label', inputAriaLabel(paneId));
}

/**
 * Say where the keyboard actor sends keys now — a pane id, or `left-sidebar`
 * when the tree holds the keyboard — as `data-keyboard-target` on this input.
 * The actor learns of a focus change by message, after the app's context has
 * it; a test that waits on this attribute knows the next key goes where it
 * means, rather than sleeping and hoping.
 */
export function markKeyboardTarget(target: string): void {
  keyboardTarget = target;
  if (input) input.dataset.keyboardTarget = target;
}

/** The OS queries the focused field's screen bounds to place its native candidates. */
export function alignImeInputWithCursor(anchor: HTMLElement, box = anchor.getBoundingClientRect()) {
  if (
    !input ||
    !activePaneId ||
    anchor.closest<HTMLElement>(PANE_SURFACE)?.dataset.paneId !== activePaneId
  )
    return;
  if (!box.height) return;
  input.style.left = `${box.left}px`;
  input.style.top = `${box.top}px`;
  input.style.height = `${box.height}px`;
}

function focusInput(paneId: PaneId): void {
  setKeyboardInputTarget(paneId);
  const inp = ensureInput();
  if (document.activeElement !== inp) {
    clearField();
    const pane = Array.from(document.querySelectorAll<HTMLElement>(PANE_SURFACE)).find(
      (el) => el.dataset.paneId === paneId,
    );
    const cursor = pane?.querySelector<HTMLElement>(dot(TERMINAL_CURSOR));
    if (cursor) alignImeInputWithCursor(cursor);
    inp.focus({ preventScroll: true });
  }
}

export function focusKeyboardInput(paneId: PaneId): void {
  focusInput(paneId);
}

let keyboardReturn: (() => void) | null = null;

/** How the keyboard actor hands the keyboard back to its pane, for `returnKeyboardToPane`. */
export function setKeyboardReturn(give: () => void): () => void {
  keyboardReturn = give;
  return () => {
    if (keyboardReturn === give) keyboardReturn = null;
  };
}

/**
 * An overlay that held the focus has closed (the command palette, a menu, the
 * tab overview): the keyboard goes back to the pane it is for, unless the
 * focus has gone on to a field, so text that arrives as input events (an IME
 * commit, dictation, the emoji picker) reaches the pane.
 */
export function returnKeyboardToPane(): void {
  keyboardReturn?.();
}

/**
 * Note whether the hidden input has the focus now; the returned function puts
 * it back if it has lost it since. WebKit moves the focus on a touch whatever
 * a handler prevents, and a tap on a key must not change who has the keyboard.
 */
export function holdMobileKeyboard(): () => void {
  const held = input !== null && document.activeElement === input;
  return () => {
    if (held && input && document.activeElement !== input) input.focus({ preventScroll: true });
  };
}

export function isMobileKeyboardOpen(): boolean {
  return input !== null && document.activeElement === input;
}

/**
 * The key row's ⌨ key, and a tap on the pane that has the keyboard: put the
 * keyboard away if it is up, bring it up for `paneId` otherwise.
 */
export function toggleMobileKeyboard(paneId: PaneId | null): void {
  if (!isTouchDevice()) return;
  const inp = ensureInput();
  if (document.activeElement === inp) {
    inp.blur();
    activePaneId = null;
  } else if (paneId) {
    focusInput(paneId);
  }
}

export function raiseMobileKeyboard(paneId: PaneId): void {
  if (!isTouchDevice()) return;
  focusInput(paneId);
}

/**
 * Text from somewhere other than a keyboard — the mic key's dictation — typed
 * as the phone keyboard types it: into the pane the keyboard is for, or the
 * pane keys go to when it is down, through the latched ctrl and alt.
 */
export function typeText(text: string): void {
  onText?.(text, activePaneId);
}

export function focusMobileInput(paneId: PaneId): void {
  if (!isTouchDevice()) return;
  if (isMobileKeyboardOpen()) focusInput(paneId);
}
