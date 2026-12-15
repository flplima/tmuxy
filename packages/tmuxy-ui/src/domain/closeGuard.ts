/**
 * What a close would interrupt. A pane that says it is `working` or
 * `needs-input` (`@tmuxy-pane-state`, `domain/paneState.ts`) is running
 * something the user would lose by closing it, so a close that ends one is
 * held for a confirmation (`@tmuxy-confirm-close`, on by default). Idle panes,
 * and ones that only failed or have unread output, close at once.
 *
 * A close of one pane or one tab is also held while the plugins that guard
 * it (`[[guards]]`, named in the inventory) are asked, and stays held, as
 * the same question, when one objects.
 *
 * What is asked about: tmuxy's own close ops, and a command string as far as
 * `closedByCommand` reads it. A close tmux runs without the client (a raw
 * `tmux kill-pane`, another client) is not seen here at all; a shell's
 * `tmuxy pane kill` / `tab kill` refuses the same panes itself (`_guard_close`).
 */

import type { TmuxPane } from './client';
import type { TmuxOp } from './commands';
import type { Objection } from './backendCalls';
import { realId, type PaneId, type WindowId } from './ids';
import type { GuardEvent } from './plugins';
import { BUSY_PANE_STATE_PHRASE, paneStateFor, type PaneStateName } from './paneState';

export interface BusyPane {
  readonly paneId: PaneId;
  /** The program in front (`#{pane_current_command}`). */
  readonly command: string;
  readonly state: PaneStateName;
}

/** A close waiting for the user's answer. */
export interface PendingClose {
  readonly op: TmuxOp;
  /** The exact string the op was parsed from, when a binding issued it. */
  readonly wire: string | undefined;
  /** What it closes: one pane, one tab, or more than the client can name (`kill-pane -a`). */
  readonly scope: 'pane' | 'tab' | 'several';
  /** The panes it would end that are busy. */
  readonly busy: readonly BusyPane[];
  /** The plugin guards asked about it, when some guard its event. */
  readonly guard: GuardCall | null;
  /** The ticket of the guard call still out, null once answered (or none was made). */
  readonly waitingOn: number | null;
  /** What the guards said against it. */
  readonly objections: readonly Objection[];
  /** Asked for by the command itself (`confirm-before`): asked even when nothing objects. */
  readonly asked: boolean;
}

/** What `run_close_guards` is asked: the close's event and its pane (`%N`) or tab (`@N`). */
export interface GuardCall {
  readonly event: GuardEvent;
  readonly target: string;
}

/** The objection a guard call that failed counts as: one that could not look is no yes. */
export function couldNotCheck(reason: string): Objection {
  return { plugin: 'plugins', guard: '', message: `plugins: could not check (${reason})` };
}

type GuardPane = Pick<TmuxPane, 'tmuxId' | 'windowId' | 'command' | 'paneState' | 'paneAsk'>;

export interface GuardModel {
  readonly panes: readonly GuardPane[];
  /** The pane a close with no target acts on: the one the keyboard is in. */
  readonly focusPaneId: PaneId | null;
  readonly activeWindowId: WindowId | null;
  /** The op came as a command string (a binding, the prompt), not from a menu. */
  readonly typed: boolean;
  readonly sessionName: string;
}

interface Closed {
  readonly scope: PendingClose['scope'];
  readonly panes: readonly GuardPane[];
  /** The one pane or tab it closes, as a guard call names it. */
  readonly guard?: GuardCall;
}

/** The guard call for a close of exactly `target`; none for a placeholder id. */
function guardOf(event: GuardEvent, target: string | null | undefined): GuardCall | undefined {
  return target && /^[%@]\d+$/.test(target) ? { event, target } : undefined;
}

/** One command of a raw string that ends programs, as far as the client reads tmux's syntax. */
const KILL =
  /^(kill-pane|killp|kill-window|killw|kill-session|kill-server|respawn-pane|respawnp|respawn-window|respawnw)\b(.*)$/;

/**
 * What a command the parser left as a string would end. Only an exact pane
 * (`-t %N`) or tab (`-t @N`) is resolved; `-a` is everything else in the
 * window or the session; any other target (an index, a name) could be any
 * pane, so every pane counts. A respawn ends a program only with `-k`. Not
 * read: a verb shortened to a prefix (`kill-p`), and a kill wrapped in another
 * command (`if-shell`, `run-shell`); the dispatcher unwraps `confirm-before`.
 */
function closedByCommand(command: string, model: GuardModel): Closed | null {
  const match = KILL.exec(command.trim());
  if (!match) return null;
  const [, verb, rest] = match;
  if (verb.startsWith('respawn') && !/(^|\s)-\w*k/.test(rest)) return null;
  const flags: KillFlags = {
    target: /(?:^|\s)-t\s*(\S+)/.exec(rest)?.[1],
    others: /(^|\s)-\w*a/.test(rest),
  };
  if (/^kill-(session|server)$/.test(verb)) return closedBySessionKill(verb, flags, model);
  return /^(kill-pane|killp|respawn-pane|respawnp)$/.test(verb)
    ? closedByPaneKill(flags, model)
    : closedByWindowKill(flags, model);
}

/** A kill's `-t` target as written, and whether `-a` turns it into "every other". */
interface KillFlags {
  readonly target: string | undefined;
  readonly others: boolean;
}

/**
 * Whether a `kill-session` target is this session. Only a plain name can be
 * told apart: `=name` is exact, and a bare name is another session when it
 * is neither this one's name nor a prefix of it (tmux matches prefixes). An
 * id (`$0`), a quoted name, a pattern or a `name:window` form is not read:
 * it may be this session, so it is null and the kill is asked about.
 */
function namesThisSession(target: string | undefined, sessionName: string): boolean | null {
  if (target === undefined) return true;
  const exact = target.startsWith('=');
  const name = target.replace(/^=/, '').replace(/:$/, '');
  if (!/^[\w.@+-]+$/.test(name)) return null;
  if (name === sessionName) return true;
  return !exact && sessionName.startsWith(name) ? null : false;
}

/**
 * Another session's panes are not this client's to count, unless `-a` makes
 * this one of "every other session". A target that cannot be shown to be
 * another session counts as this one.
 */
function closedBySessionKill(verb: string, flags: KillFlags, model: GuardModel): Closed | null {
  const here = /server/.test(verb) ? true : namesThisSession(flags.target, model.sessionName);
  const spared = here === null ? false : here === flags.others;
  return spared ? null : { scope: 'several', panes: model.panes };
}

function closedByPaneKill({ target, others }: KillFlags, model: GuardModel): Closed {
  if (target && !/^%\d+$/.test(target)) return { scope: 'several', panes: model.panes };
  const paneId = target ?? model.focusPaneId;
  if (!others) {
    return {
      scope: 'pane',
      panes: model.panes.filter((p) => p.tmuxId === paneId),
      guard: guardOf('pane.close', paneId),
    };
  }
  const windowId = model.panes.find((p) => p.tmuxId === paneId)?.windowId;
  return {
    scope: 'several',
    panes: model.panes.filter((p) => p.windowId === windowId && p.tmuxId !== paneId),
  };
}

function closedByWindowKill({ target, others }: KillFlags, model: GuardModel): Closed {
  if (target && !/^@\d+$/.test(target)) return { scope: 'several', panes: model.panes };
  const windowId = target ?? model.activeWindowId;
  return others
    ? { scope: 'several', panes: model.panes.filter((p) => p.windowId !== windowId) }
    : {
        scope: 'tab',
        panes: model.panes.filter((p) => p.windowId === windowId),
        guard: guardOf('tab.close', windowId),
      };
}

/** A raw string is a command list: each command of it is read on its own. */
function closedByRaw(command: string, model: GuardModel): Closed | null {
  const parts = command
    .split(/\s*\\?;\s*/)
    .map((part) => closedByCommand(part, model))
    .filter((part): part is Closed => part !== null);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const panes = new Set(parts.flatMap((part) => part.panes));
  return { scope: 'several', panes: [...panes] };
}

function closedPanes(op: TmuxOp, model: GuardModel): Closed | null {
  switch (op._tag) {
    case 'KillPane':
    case 'GroupClose': {
      const paneId = op.paneId ?? realId(model.focusPaneId);
      return {
        scope: 'pane',
        panes: model.panes.filter((p) => p.tmuxId === paneId),
        guard: guardOf('pane.close', paneId),
      };
    }
    case 'KillWindow': {
      const windowId = op.windowId ?? realId(model.activeWindowId);
      return {
        scope: 'tab',
        panes: model.panes.filter((p) => p.windowId === windowId),
        guard: guardOf('tab.close', windowId),
      };
    }
    case 'KillSession':
      // The menu's Kill Session asks every time itself; a typed one asks here.
      // Another session's panes are not this client's to count.
      return model.typed && (!op.name || op.name === model.sessionName)
        ? { scope: 'several', panes: model.panes }
        : null;
    case 'RawCommand':
      return closedByRaw(op.command, model);
    default:
      return null;
  }
}

function busyOf(panes: readonly GuardPane[]): BusyPane[] {
  return panes
    .map((pane) => ({ paneId: pane.tmuxId, command: pane.command, state: paneStateFor(pane) }))
    .filter((pane) => pane.state in BUSY_PANE_STATE_PHRASE);
}

/**
 * The question `op` is held for, or null when it may go at once: it closes
 * nothing busy, and no installed plugin guards (`guarded`) its event. A
 * close a plugin guards comes back with its `guard` call to make, not yet
 * waiting on one (the dispatcher hands it its ticket). A close of several
 * panes or tabs at once asks no guard: guards are for one pane or one tab.
 */
export function heldClose(
  op: TmuxOp,
  wire: string | undefined,
  model: GuardModel,
  guarded: ReadonlySet<GuardEvent>,
): PendingClose | null {
  const pending = askedClose(op, wire, model, guarded);
  return pending && (pending.busy.length > 0 || pending.guard)
    ? { ...pending, asked: false }
    : null;
}

/**
 * The question for a close the command asks about itself (`confirm-before
 * kill-pane`, tmux's own `prefix x`): asked whatever is busy, the guards still
 * called. Null when `op` closes nothing the client can read.
 */
export function askedClose(
  op: TmuxOp,
  wire: string | undefined,
  model: GuardModel,
  guarded: ReadonlySet<GuardEvent>,
): PendingClose | null {
  const closed = closedPanes(op, model);
  if (!closed) return null;
  const busy = busyOf(closed.panes);
  const guard = closed.guard && guarded.has(closed.guard.event) ? closed.guard : null;
  return {
    op,
    wire,
    scope: closed.scope,
    busy,
    guard,
    waitingOn: null,
    objections: [],
    asked: true,
  };
}

/** What a guard call's answer makes of the close waiting on it. */
export type GuardsAnswer =
  /** Not the call the close waits on (it was answered, cancelled, or replaced). */
  | { readonly kind: 'stale' }
  /** Nothing objects and nothing is busy: the close goes ahead. */
  | { readonly kind: 'close'; readonly pending: PendingClose }
  /** The question, now with what the guards said. */
  | { readonly kind: 'ask'; readonly pending: PendingClose };

export function answerGuards(
  pending: PendingClose | null,
  ticket: number,
  objections: readonly Objection[],
): GuardsAnswer {
  if (!pending || pending.waitingOn !== ticket) return { kind: 'stale' };
  const answered = { ...pending, waitingOn: null, objections };
  return objections.length === 0 && pending.busy.length === 0 && !pending.asked
    ? { kind: 'close', pending: answered }
    : { kind: 'ask', pending: answered };
}

/** Whether what a guard call names is still there to close. */
function guardTargetLive(guard: GuardCall, panes: readonly GuardPane[]): boolean {
  return panes.some((p) => (guard.event === 'pane.close' ? p.tmuxId : p.windowId) === guard.target);
}

/**
 * Whether the pane or tab a `confirm-before` close names is still there: the
 * op's own target, else the pane its binding was pinned to. A close that names
 * neither acts on whatever has the keyboard, which is always there.
 */
function askedTargetLive(pending: PendingClose, panes: readonly GuardPane[]): boolean {
  const { op, wire } = pending;
  if (op._tag === 'KillWindow' && op.windowId) return panes.some((p) => p.windowId === op.windowId);
  const named = op._tag === 'KillPane' || op._tag === 'GroupClose' ? op.paneId : null;
  const paneId = named ?? (wire ? /(?:^|;\s*)select-pane -t (%\d+)/.exec(wire)?.[1] : undefined);
  return !paneId || panes.some((p) => p.tmuxId === paneId);
}

/**
 * The question as the panes are now: null once it asks about nothing (no
 * pane it named is still busy, no guard call is out and none objected), or
 * once the pane or tab its guards were asked about is gone, so a stale one
 * is not left up and a late answer finds nothing to bring back. A question
 * the command asked for itself (`confirm-before`) stays until it is answered
 * or what it would close is gone.
 */
export function stillPending(
  pending: PendingClose | null,
  panes: readonly GuardPane[],
): PendingClose | null {
  if (!pending) return null;
  if (pending.guard && !guardTargetLive(pending.guard, panes)) return null;
  if (pending.asked && !askedTargetLive(pending, panes)) return null;
  const busy = pending.busy.filter((held) => {
    const pane = panes.find((p) => p.tmuxId === held.paneId);
    return pane !== undefined && paneStateFor(pane) in BUSY_PANE_STATE_PHRASE;
  });
  const answered = pending.waitingOn === null && pending.objections.length === 0;
  if (busy.length === 0 && answered && !pending.asked) {
    return null;
  }
  return busy.length === pending.busy.length ? pending : { ...pending, busy };
}
