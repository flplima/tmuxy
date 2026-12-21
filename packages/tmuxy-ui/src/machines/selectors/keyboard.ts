/**
 * Who holds the keyboard, and what a key typed now acts on: the one place the
 * key target is worked out, for the machine and for the keyboard actor alike.
 */

import type { AppMachineContext } from '../types/context';
import type { KeyboardOwner } from '../types/domain';
import type { CopyModeState } from '../../domain/copyMode';
import type { KeyBindings } from '../../domain/wire';
import { realId, type PaneId } from '../../domain/ids';
import { pinPrefix } from '../../domain/commandHelpers';
import { paneAskFor, paneOverlayAskFor, paneSendFor, type PaneAsk } from '../../domain/paneAsk';
import { mirrorSourceOf, throughMirror } from '../../domain/paneMirror';
import { visibleFloats } from './panesAndSidebars';

export const PANES_OWN_KEYBOARD: KeyboardOwner = { kind: 'panes' };

/**
 * The keyboard's owner once the floats on screen are `visible` (bottom-most
 * first). With `claim` the topmost takes it (a float came into view, or the
 * user switched to a tab that has one); a float that holds it and left the
 * screen hands it to the topmost one left, or back to the panes.
 */
export function ownerAfterFloats(
  owner: KeyboardOwner,
  visible: readonly PaneId[],
  claim: boolean,
): KeyboardOwner {
  const top = visible.length > 0 ? visible[visible.length - 1] : null;
  if (claim && top) return owner.kind === 'float' && owner.paneId === top ? owner : float(top);
  if (owner.kind === 'float' && !visible.includes(owner.paneId)) {
    return top ? float(top) : PANES_OWN_KEYBOARD;
  }
  return owner;
}

function float(paneId: PaneId): KeyboardOwner {
  return { kind: 'float', paneId };
}

/**
 * Whether a column holds the keyboard and draws what it shows (the tree, a
 * list panel): its keys are its own and none reach a pane.
 */
export function ownerIsDrawn(owner: KeyboardOwner): boolean {
  if (owner.kind !== 'left' && owner.kind !== 'right') return false;
  return owner.drawn ?? owner.kind === 'left';
}

/** The pane a float or a column's pane holds the keyboard for, or null (the panes, a drawn panel). */
export function overlayPaneId(owner: KeyboardOwner): PaneId | null {
  if (owner.kind === 'panes' || ownerIsDrawn(owner)) return null;
  return owner.paneId;
}

/** The keyboard is somewhere other than the tiled panes. */
export function selectKeyboardElsewhere(context: AppMachineContext): boolean {
  return context.keyboardOwner.kind !== 'panes';
}

/** Whether `side`'s column holds the keyboard. */
export function selectSidebarHoldsKeyboard(
  context: AppMachineContext,
  side: 'left' | 'right',
): boolean {
  return context.keyboardOwner.kind === side;
}

/**
 * Whether `paneId` is the pane keys go to: the float or dock that holds the
 * keyboard, or, while the panes hold it, the active pane of the tab in front.
 * The one answer for every surface that takes keys of its own (a widget, a
 * preview), so none takes them while a float, the dock or the tree has them.
 */
export function selectPaneHoldsKeyboard(context: AppMachineContext, paneId: PaneId): boolean {
  const owner = context.keyboardOwner;
  if (owner.kind !== 'panes') return !ownerIsDrawn(owner) && owner.paneId === paneId;
  const pane = context.panes.find((p) => p.tmuxId === paneId);
  return pane?.active === true && pane.windowId === context.activeWindowId;
}

/** The float holding the keyboard, if one does. */
export function selectFocusedFloat(context: AppMachineContext): PaneId | null {
  return context.keyboardOwner.kind === 'float' ? context.keyboardOwner.paneId : null;
}

/**
 * The pane keys are typed into: the float or dock that holds the keyboard,
 * else the active pane — or the session, while that pane is a placeholder
 * tmux has not named yet.
 */
export function selectKeyTarget(context: AppMachineContext): string {
  const paneId = overlayPaneId(context.keyboardOwner) ?? context.activePaneId;
  // A stand-in's keys are its source's (domain/paneMirror.ts).
  return realId(paneId && throughMirror(context.panes, paneId)) ?? context.sessionName;
}

/**
 * The panes the user can see in the active tab: its own, plus the floats drawn
 * over it (a float lives in a window of its own, so a window test alone would
 * miss one the user is looking straight at), plus the panes its stand-ins mirror.
 */
export function selectOnScreenPaneIds(context: AppMachineContext): Set<PaneId> {
  const ids = new Set(
    visibleFloats(context.floatPanes, context.windows, context.activeWindowId).map((f) => f.paneId),
  );
  for (const pane of context.panes) {
    if (pane.windowId === context.activeWindowId) ids.add(pane.tmuxId);
  }
  // A stand-in on screen shows its source's screen, so the source is seen too.
  for (const id of [...ids]) {
    const source = mirrorSourceOf(context.panes, id);
    if (source) ids.add(source);
  }
  return ids;
}

/** The panes on screen with a `tmuxy pane send` waiting for an answer. */
export function selectVisibleSendAsks(context: AppMachineContext): PaneId[] {
  const onScreen = selectOnScreenPaneIds(context);
  return context.panes
    .filter((pane) => onScreen.has(pane.tmuxId) && paneSendFor(pane) !== null)
    .map((pane) => pane.tmuxId);
}

/**
 * The pane whose pending question should render inside the portrait phone
 * bottom sheet (`PhoneBottomView`) instead of cramped over the shrunk 80-col
 * terminal. Returns null on desktop and in landscape phone layout (where the
 * bottom sheet is absent) so in-pane `AskOverlay` handles it there.
 */
export function selectPhoneBottomAskPaneId(context: AppMachineContext): PaneId | null {
  if (!context.phoneLayout || context.phoneLandscape) return null;
  const focusId = selectKeyFocusPane(context);
  if (focusId) {
    const focusPane = context.panes.find((p) => p.tmuxId === focusId);
    if (paneOverlayAskFor(focusPane)) return focusId;
  }
  const activePane = context.activePaneId
    ? context.panes.find((p) => p.tmuxId === context.activePaneId)
    : context.panes.find((p) => p.active && p.windowId === context.activeWindowId);
  if (
    activePane &&
    activePane.windowId === context.activeWindowId &&
    paneOverlayAskFor(activePane)
  ) {
    return activePane.tmuxId;
  }
  return null;
}

/**
 * What a binding runs in: `select-window`/`select-pane` pinned to what the
 * user sees, since tmux's own current window and pane can lag an optimistic
 * switch. A float or the dock pins its own pane; a placeholder window is one
 * tmux has not named yet, so it cannot be a target, and left unpinned the
 * binding runs in tmux's current window, which a just-created window is.
 */
function bindingPin(context: AppMachineContext): string {
  const overlay = overlayPaneId(context.keyboardOwner);
  if (overlay) return pinPrefix(null, realId(overlay));
  let pane = realId(context.activePaneId);
  const liveWindow = realId(context.activeWindowId);
  const windowId = liveWindow ?? context.panes.find((p) => p.tmuxId === pane)?.windowId ?? null;
  if (!windowId) return pinPrefix(null, pane);
  const inWindow = (id: PaneId | null) =>
    id !== null && context.panes.some((p) => p.tmuxId === id && p.windowId === windowId);
  if (!inWindow(pane)) {
    pane = realId(context.panes.find((p) => p.windowId === windowId && p.active)?.tmuxId ?? null);
  }
  return pinPrefix(windowId, pane);
}

/**
 * Everything the keyboard actor needs to classify a key: the machine's view
 * of the keyboard, as one value. The actor never reads the machine's context;
 * it is handed this (machines/contextView.ts).
 */
export interface KeyContext {
  /** The app has the focus: keys are the app's at all. */
  readonly enabled: boolean;
  readonly owner: KeyboardOwner;
  readonly sessionName: string;
  readonly activePaneId: PaneId | null;
  /** Where typed keys go (selectKeyTarget). */
  readonly target: string;
  /** The pane that text typed or dropped into `paneId` reaches: its source when it is a stand-in (domain/paneMirror.ts). */
  readonly throughMirror: (paneId: PaneId) => PaneId;
  /** The `select-window`/`select-pane` prefix a binding runs under. */
  readonly bindingPin: string;
  readonly keybindings: KeyBindings | null;
  readonly keysViewOpen: boolean;
  /** A close is waiting for the user's answer (Enter closes, Escape keeps). */
  readonly closePending: boolean;
  /** The command palette is open: its own field takes the keys. */
  readonly paletteOpen: boolean;
  /** The pane a scroll view, copy mode or a question applies to; null while the tree holds the keyboard. */
  readonly focusPaneId: PaneId | null;
  /** The focused pane is on the alternate screen or tracks the mouse, so Escape reaches its program. */
  readonly focusPaneTakesEscape: boolean;
  /** That pane's client-side copy-mode or scroll-view record. */
  readonly copy: CopyModeState | undefined;
  /** That pane's pending question. */
  readonly ask: PaneAsk | null;
  /** `paneId` has a question over it or is in copy mode: no paste or drop reaches it. */
  readonly refusesPaste: (paneId: PaneId) => boolean;
  /** Some pane on screen has a send waiting for an answer (Cmd+Enter allows them all). */
  readonly sendPendingOnScreen: boolean;
  /** On macOS, Option sends Meta (`M-<key>`) for every key instead of typing Mac characters. */
  readonly optionAsMeta: boolean;
}

/**
 * Whether a paste or a drop may reach `paneId` now (null: the keyboard's
 * target, with no pane in front). Never under the palette, never behind the
 * close question, which holds typed keys back too, and never into a pane in
 * copy mode or with a question over it.
 */
export function pasteReaches(keys: KeyContext, paneId: PaneId | null): boolean {
  if (keys.paletteOpen || keys.closePending) return false;
  return paneId === null || !keys.refusesPaste(paneId);
}

/**
 * The pane a key's copy-mode, scroll-view or question handling applies to:
 * the float or dock holding the keyboard, else the active pane; none while
 * the tree holds it.
 */
export function selectKeyFocusPane(context: AppMachineContext): PaneId | null {
  const owner = context.keyboardOwner;
  const paneId = ownerIsDrawn(owner) ? null : (overlayPaneId(owner) ?? context.activePaneId);
  // A stand-in's copy mode and scroll view are its source's: that is the screen it draws.
  return paneId && throughMirror(context.panes, paneId);
}

export function selectKeyContext(context: AppMachineContext): KeyContext {
  const owner = context.keyboardOwner;
  const focusPaneId = selectKeyFocusPane(context);
  const focusPane = focusPaneId ? context.panes.find((p) => p.tmuxId === focusPaneId) : undefined;
  return {
    enabled: context.appFocused,
    owner,
    sessionName: context.sessionName,
    activePaneId: context.activePaneId,
    target: selectKeyTarget(context),
    throughMirror: (paneId) => throughMirror(context.panes, paneId),
    bindingPin: bindingPin(context),
    keybindings: context.keybindings,
    keysViewOpen: context.keysViewOpen,
    closePending: context.pendingClose !== null,
    paletteOpen: context.palette !== null,
    focusPaneId,
    focusPaneTakesEscape: Boolean(focusPane?.alternateOn || focusPane?.mouseAnyFlag),
    copy: focusPaneId ? context.copyModeStates[focusPaneId] : undefined,
    ask: focusPane ? paneAskFor(focusPane) : null,
    refusesPaste: (paneId) =>
      context.copyModeStates[paneId]?.mode === 'copy' ||
      paneAskFor(context.panes.find((p) => p.tmuxId === paneId)) !== null,
    sendPendingOnScreen: selectVisibleSendAsks(context).length > 0,
    optionAsMeta: context.optionAsMeta,
  };
}

/**
 * The surface the keyboard follows on the page: the hidden input's pane, and
 * the `data-keyboard-target` mark a test can wait on. Two key contexts with
 * the same of these need no re-aim.
 */
export function sameKeyboardSurface(a: KeyContext, b: KeyContext): boolean {
  return (
    a.enabled === b.enabled &&
    a.owner.kind === b.owner.kind &&
    overlayPaneId(a.owner) === overlayPaneId(b.owner) &&
    a.activePaneId === b.activePaneId &&
    a.sessionName === b.sessionName
  );
}
