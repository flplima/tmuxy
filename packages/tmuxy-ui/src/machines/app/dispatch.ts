/**
 * The app's command entry, part of the app machine's own orchestration (it
 * hands work to several slices). A command enters the app one of two ways:
 * `DISPATCH_OP` (an op the client itself issues) or `SEND_TMUX_COMMAND` (a
 * string — a binding, what the user typed at the prompt — parsed into the op
 * it means). Both end in `routeOp`, the one routing step.
 *
 * Some ops never reach tmux — the client is the one that shows a command
 * prompt, a status message or copy mode. Tab and group navigation take the
 * paths a click takes (`SELECT_TAB`, `SELECT_PANE`), and
 * horizontal navigation can cross into a sidebar. Everything else goes to the
 * store, which predicts it and sends it.
 */

import { sendTo } from 'xstate';
import { act, type Ctx, type Enqueue, type EnqueueAction } from './actionTypes';
import { TmuxOp, type TmuxOpOf } from '../../domain/commands';
import { selectWindowTarget, stripTabs, tmuxLandsOnTab } from '../../domain/windows';
import { isMultiStep } from '../../domain/opTraits';
import { throughMirror } from '../../domain/paneMirror';
import { realId, type PaneId, type WindowId } from '../../domain/ids';
import {
  confirmBefore,
  parseCommandToOp,
  stripPin,
  tabPosition,
  type ConfirmBefore,
} from '../../domain/store/parseCommand';
import {
  answerGuards,
  askedClose,
  heldClose,
  type GuardModel,
  type PendingClose,
} from '../../domain/closeGuard';
import { guardedCloses } from '../../domain/plugins';
import { selectFocusedFloat, selectKeyFocusPane } from '../selectors/keyboard';
import { getActivePaneInGroup, selectSidebarFocusable } from '../selectors/panesAndSidebars';
import { gridExtent } from '../../domain/paneGeometry';

/**
 * The client's active window and pane, as targets tmux can resolve: null
 * while either is still the placeholder of a predicted split or new window,
 * so the command falls back to tmux's own current one instead of failing.
 */
function activeTargets(context: Ctx): { windowId: WindowId | null; paneId: PaneId | null } {
  return { windowId: realId(context.activeWindowId), paneId: realId(context.activePaneId) };
}

/**
 * Fill in the targets an op leaves to "tmux's current one" where the client's
 * own idea of current is the better one: tmux's current window and pane can
 * lag the user's focus (an optimistic tab switch, a control-mode client whose
 * current window drifts under `window-size manual`).
 */
function bindActiveTargets(op: TmuxOp, context: Ctx): TmuxOp {
  const active = activeTargets(context);
  switch (op._tag) {
    case 'CyclePane':
      return op.windowId || !active.windowId ? op : TmuxOp.CyclePane({ windowId: active.windowId });
    case 'GroupAdd': {
      if (op.pane || !active.paneId) return op;
      const pane = context.panes.find((p) => p.tmuxId === active.paneId);
      return pane
        ? TmuxOp.GroupAdd({
            pane: { paneId: pane.tmuxId, width: pane.width, height: pane.height },
          })
        : op;
    }
    default:
      return op;
  }
}

/**
 * The group member a step lands on, mirroring the shell scripts: index off
 * the member in view and step ±1 — wrapping for the group commands, stopping
 * at the ends for Ctrl+h / Ctrl+l (`wrap: false`), whose key then falls
 * through to the pane beside or the sidebar exactly as the `nav` script does.
 * Null when the focus is in no group, or the step would stay put.
 */
function groupStepTarget(direction: 'next' | 'prev', wrap: boolean, context: Ctx): PaneId | null {
  // The user's perceived focus — the optimistically-set activePaneId — so
  // back-to-back steps don't get stuck on a stale visible pane.
  const focus = context.activePaneId;
  if (!focus) return null;
  const group = Object.values(context.paneGroups).find((g) => g.paneIds.includes(focus));
  if (!group || group.paneIds.length <= 1) return null;
  const visibleId = getActivePaneInGroup(context, group);
  if (!visibleId) return null;
  const count = group.paneIds.length;
  let index = group.paneIds.indexOf(visibleId) + (direction === 'next' ? 1 : -1);
  if (index < 0 || index >= count) {
    if (!wrap) return null;
    index = (index + count) % count;
  }
  const target = group.paneIds[index];
  return target && target !== visibleId ? target : null;
}

/**
 * Horizontal navigation at a sidebar's boundary: out of a focused column back
 * to the panes, or from the outermost pane into an open column (instead of a
 * tmux no-op). Inside a group, the members come first. True when handled.
 */
function routeSidebarNav(direction: 'L' | 'R', context: Ctx, enqueue: Enqueue): boolean {
  // Leaving a focused column always works, even when the pane underneath
  // happens to be in a group; nav further outward has nowhere to go.
  const owner = context.keyboardOwner.kind;
  if (owner === 'left' || owner === 'right') {
    if (direction === (owner === 'left' ? 'R' : 'L')) {
      enqueue.raise({ type: 'BLUR_SIDEBAR', side: owner });
    }
    return true;
  }
  const member = groupStepTarget(direction === 'L' ? 'prev' : 'next', false, context);
  if (member) {
    enqueue.raise({ type: 'SELECT_PANE', paneId: member });
    return true;
  }
  const pane = context.panes.find((p) => p.tmuxId === context.activePaneId);
  if (!pane) return false;
  const gridWidth = gridExtent(context.panes, context.activeWindowId ?? pane.windowId, {
    cols: context.totalWidth,
    rows: context.totalHeight,
  }).cols;
  const atEdge = direction === 'L' ? pane.x === 0 : pane.x + pane.width >= gridWidth;
  if (!atEdge) return false;
  const side = direction === 'L' ? 'left' : 'right';
  if (selectSidebarFocusable(context, side)) {
    enqueue.raise({ type: 'FOCUS_SIDEBAR', side });
    return true;
  }
  // On a phone a sidebar window can stay unhidden in tmux even while hidden
  // behind a bottom-sheet tab; stopping here keeps `tmuxy-nav-*` from asking
  // tmux to focus that unseen column.
  return context.phoneLayout;
}

/**
 * A tab command, read against the strip: the tab it lands on is picked as a
 * click picks it (the scroll views it leaves). A step with no other tab to
 * take, or an index no tab holds, ends here: tmux counts the windows of the
 * floats and sidebars too, and would make one of them current. True when
 * handled.
 */
function routeTabSwitch(op: TmuxOpOf<'SelectWindow'>, context: Ctx, enqueue: Enqueue): boolean {
  const window = selectWindowTarget(op.target, context.windows, context.activeWindowId);
  if (window) enqueue.raise({ type: 'SELECT_TAB', windowId: window.id });
  return window !== null || !tmuxLandsOnTab(op.target, context.windows);
}

function pinnedPaneOf(wire: string | undefined): PaneId | null {
  const match = wire ? /(?:^|;\s*)select-pane -t (%\d+)\s*\\?;/.exec(wire)?.[1] : undefined;
  return (match as PaneId | undefined) ?? null;
}

/**
 * What a close is checked against. A close that names no pane acts on the one
 * the keyboard is in: the pane a binding was pinned to when its key was
 * pressed (a float or the dock pins its own), else the keyboard's pane now.
 */
function guardModel(wire: string | undefined, context: Ctx): GuardModel {
  const pinned = pinnedPaneOf(wire);
  // tmux resolves a pinned binding's window from the pinned pane's.
  const pinnedWindow = context.panes.find((p) => p.tmuxId === pinned)?.windowId;
  return {
    panes: context.panes,
    sessionName: context.sessionName,
    focusPaneId: pinned ?? selectKeyFocusPane(context) ?? context.activePaneId,
    activeWindowId: pinnedWindow ?? context.activeWindowId,
    typed: wire !== undefined,
  };
}

/** Numbers each guard call, so an answer finds the close that asked, or none. */
let guardTickets = 0;

/**
 * Route `op`. `wire` is the exact string to send instead of the op's own form,
 * when the op was parsed from one (a binding keeps its pin and its flags).
 * `confirmed` is the user's yes to a close that was held.
 */
function routeOp(
  op: TmuxOp,
  wire: string | undefined,
  context: Ctx,
  enqueue: Enqueue,
  confirmed = false,
) {
  // A close that would end a pane still at work, or one a plugin guards,
  // waits: every way to close arrives here (a button, a menu, a binding, the
  // prompt). A guarded one asks the server first, the dialog checking.
  const held =
    !confirmed && context.confirmClose
      ? heldClose(op, wire, guardModel(wire, context), guardedCloses(context.plugins))
      : null;
  if (held) holdClose(held, enqueue);
  else routeFreeOp(op, wire, context, enqueue);
}

/** Show the question a close is held for, the guards asked first when some guard it. */
function holdClose(held: PendingClose, enqueue: Enqueue) {
  if (!held.guard) {
    enqueue.raise({ type: 'REQUEST_CLOSE_CONFIRM', pending: held });
    return;
  }
  const ticket = ++guardTickets;
  enqueue.raise({ type: 'REQUEST_CLOSE_CONFIRM', pending: { ...held, waitingOn: ticket } });
  enqueue(sendTo('tmux', { type: 'RUN_CLOSE_GUARDS' as const, ...held.guard, ticket }));
}

/**
 * A `confirm-before` (tmux's own `prefix x` and `prefix &`) never goes to
 * tmux: its prompt would open on the control client, which no key reaches,
 * and tmux would hold every later command of the app behind it. The client
 * asks instead: a close in its close question, whatever is busy; any other
 * command in the command prompt, filled in, where Enter runs it and Escape
 * drops it. The pin stays on the command it asks about.
 */
function askBefore(asked: ConfirmBefore, pin: string, context: Ctx, enqueue: Enqueue) {
  if (!asked.command) return;
  const wire = pin + asked.command;
  const op = parseCommandToOp(wire);
  const pending = askedClose(op, wire, guardModel(wire, context), guardedCloses(context.plugins));
  if (pending) {
    holdClose(pending, enqueue);
    return;
  }
  enqueue.raise({
    type: 'OPEN_COMMAND_PROMPT',
    prompt: asked.prompt,
    initial: asked.command,
    template: null,
  });
}

/**
 * The copy mode the client draws: opened here, and left as `q` leaves it.
 * False for any other op, and for a cancel of a mode that is tmux's.
 */
function routeCopyMode(op: TmuxOp, context: Ctx, enqueue: Enqueue): boolean {
  if (op._tag === 'EnterCopyMode') {
    const paneId = op.paneId ?? context.activePaneId;
    // A stand-in's copy mode is its source's: that is the screen it draws.
    if (paneId)
      enqueue.raise({
        type: 'ENTER_COPY_MODE',
        paneId: throughMirror(context.panes, paneId),
        ...(op.pageUp ? { pageUp: true } : {}),
      });
    return true;
  }
  if (op._tag !== 'CancelCopyMode') return false;
  const paneId = throughMirror(context.panes, op.paneId);
  if (context.copyModeStates[paneId]?.mode !== 'copy') return false;
  enqueue.raise({ type: 'EXIT_COPY_MODE', paneId });
  return true;
}

/**
 * `BreakPane` on a float: a single-pane float is already a window of its own,
 * so unsetting its float options and selecting it turns it into a tab. A split
 * inside a float breaks out with `break-pane -s` into a fresh untagged tab.
 */
function routeBreakPane(
  op: TmuxOpOf<'BreakPane'>,
  wire: string | undefined,
  context: Ctx,
  enqueue: Enqueue,
): boolean {
  const targetPaneId = op.paneId ?? pinnedPaneOf(wire) ?? selectFocusedFloat(context);
  if (!targetPaneId) return false;
  const pane = context.panes.find((p) => p.tmuxId === targetPaneId);
  const window = pane ? context.windows.find((w) => w.id === pane.windowId) : undefined;
  if (window?.windowType !== 'float') return false;
  const panesInWindow = context.panes.filter((p) => p.windowId === window.id);
  if (panesInWindow.length > 1) {
    toStore(enqueue, TmuxOp.BreakPane({ paneId: targetPaneId }));
    return true;
  }
  enqueue.raise({ type: 'SUPPRESS_ANIMATIONS' });
  toStore(enqueue, TmuxOp.FloatToTab({ windowId: window.id }));
  return true;
}

/** A step between panes the page takes itself; false leaves it to tmux. */
function routeNavigate(
  op: Extract<TmuxOp, { _tag: 'Navigate' }>,
  context: Ctx,
  enqueue: Enqueue,
): boolean {
  // A float's pane is alone in a window that is never tmux's current one, so
  // the move would be made behind it, in the tab.
  if (context.keyboardOwner.kind === 'float') return true;
  const sideways = op.direction === 'L' || op.direction === 'R';
  return op.script === true && sideways && routeSidebarNav(op.direction, context, enqueue);
}

/** Route an op nothing holds back: to the client's own handling, or the store. */
function routeFreeOp(op: TmuxOp, wire: string | undefined, context: Ctx, enqueue: Enqueue) {
  if (routeCopyMode(op, context, enqueue)) return;
  switch (op._tag) {
    case 'CommandPrompt':
      enqueue.raise({
        type: 'OPEN_COMMAND_PROMPT',
        prompt: op.prompt,
        initial: op.initial,
        template: op.template,
      });
      return;
    case 'BreakPane':
      if (routeBreakPane(op, wire, context, enqueue)) return;
      break;
    case 'SelectWindow':
      if (routeTabSwitch(op, context, enqueue)) return;
      break;
    case 'Navigate':
      if (routeNavigate(op, context, enqueue)) return;
      break;
    case 'GroupStep': {
      // The optimistic swap + keyboard re-target a click on the group's tab
      // gets, so `<prefix> -` and friends don't lag the visible state.
      const paneId = groupStepTarget(op.direction, true, context);
      if (paneId) {
        enqueue.raise({ type: 'SELECT_PANE', paneId });
        return;
      }
      break;
    }
    default:
      break;
  }

  // A new window or a multi-step script settles into one delta server-side,
  // but the active-pane swap it ends with can still trigger a CSS transition;
  // the next model update re-enables animations. Splits are not suppressed:
  // PaneLayout's enter/shift lifecycle owns the split morph.
  if (isMultiStep(op)) enqueue.raise({ type: 'SUPPRESS_ANIMATIONS' });

  toStore(enqueue, op, wire);
}

/**
 * Hand a routed op to the store, which applies its predicted patch at once
 * (this machine sees it on the next TMUX_MODEL_UPDATE), sends it, and rolls it
 * back if the send fails. The one way an op reaches the store: `routeOp`'s
 * last step, and the actions that are themselves where an op is routed to
 * (a tab click, a pane click). Anything else raises DISPATCH_OP.
 */
export function toStore(enqueue: EnqueueAction, op: TmuxOp, wire?: string) {
  enqueue(sendTo('tmuxStore', { type: 'STORE_DISPATCH' as const, op, wire }));
}

/**
 * Resolve relative window targets in tmux commands.
 *
 * With window-size manual, the control mode client's "current window"
 * (referenced by "." in target specs like ":.+") can drift from the user's
 * active window. This replaces the implicit "." with the explicit window ID
 * so commands target the correct window regardless of CC client state.
 */
function resolveWindowTarget(command: string, activeWindowId: WindowId | null): string {
  if (activeWindowId && command.includes('-t :.')) {
    // Global: a compound command (e.g. `selectw -t :. ; swapw -t :.`) can carry
    // more than one relative window target — resolve every one, not just the first.
    return command.replace(/-t :\./g, `-t ${activeWindowId}.`);
  }
  return command;
}

/**
 * tmux format strings control mode will not resolve for us (a `run-shell`
 * from an expanded alias in a root binding), filled from the active pane.
 */
function expandPaneFormats(command: string, paneId: PaneId | null, context: Ctx): string {
  if (!paneId || !/#\{pane_(id|width|height)\}/.test(command)) return command;
  const pane = context.panes.find((p) => p.tmuxId === paneId);
  let expanded = command.replace(/#{pane_id}/g, paneId);
  if (pane) {
    expanded = expanded
      .replace(/#{pane_width}/g, String(pane.width))
      .replace(/#{pane_height}/g, String(pane.height));
  }
  return expanded;
}

export const dispatchActions = {
  /** An op the client issues itself. */
  dispatch_op: act(({ event, context, enqueue }) => {
    if (event.type !== 'DISPATCH_OP') return;
    routeOp(bindActiveTargets(event.op, context), undefined, context, enqueue);
  }),

  /**
   * The user said yes to the close being held: it goes on as it was issued.
   * Not while its guards are still being asked: a yes to what they say.
   */
  dispatch_confirmedClose: act(({ event, context, enqueue }) => {
    if (event.type !== 'CONFIRM_CLOSE' || !context.pendingClose) return;
    if (context.pendingClose.waitingOn !== null) return;
    const { op, wire } = context.pendingClose;
    routeOp(op, wire, context, enqueue, true);
    // Answered: the command UI drops the question.
    enqueue.raise({ type: 'CANCEL_CLOSE' });
  }),

  /**
   * The guards answered: with nothing against it and nothing busy the close
   * goes ahead, else the question shows what they said. An answer for a close
   * no longer held (cancelled, replaced, its pane gone) is dropped.
   */
  dispatch_guardsAnswered: act(({ event, context, enqueue }) => {
    if (event.type !== 'CLOSE_GUARDS_ANSWERED') return;
    const answer = answerGuards(context.pendingClose, event.ticket, event.objections);
    if (answer.kind === 'stale') return;
    if (answer.kind === 'ask') {
      enqueue.raise({ type: 'REQUEST_CLOSE_CONFIRM', pending: answer.pending });
      return;
    }
    routeOp(answer.pending.op, answer.pending.wire, context, enqueue, true);
    enqueue.raise({ type: 'CANCEL_CLOSE' });
  }),

  /**
   * A command that arrives as a string: resolved against the client's state,
   * parsed into the op it means, and routed like any op — with the resolved
   * string, pin and flags intact, as what goes to tmux.
   */
  dispatch_command: act(({ event, context, enqueue }) => {
    if (event.type !== 'SEND_TMUX_COMMAND') return;
    const active = activeTargets(context);
    const command = resolveWindowTarget(
      expandPaneFormats(event.command, active.paneId, context),
      active.windowId,
    );

    // `select-window -t <N>`: N is the visual tab position, not a tmux index
    // (chrome windows consume indices), so it names the window by ID —
    // never its index, which is stale whenever tmux has renumbered. A
    // position past the last tab is no tab, and the command ends here.
    const position = tabPosition(command);
    if (position !== null) {
      const positioned = stripTabs(context.windows)[position - 1];
      if (positioned) {
        routeOp(TmuxOp.SelectWindow({ target: positioned.id }), undefined, context, enqueue);
      }
      return;
    }

    const unpinned = stripPin(command);
    const asked = confirmBefore(unpinned);
    if (asked) {
      askBefore(asked, command.slice(0, command.length - unpinned.length), context, enqueue);
      return;
    }

    routeOp(parseCommandToOp(command), command, context, enqueue);
  }),
};
