/**
 * Every connection state takes what the connected state takes, or says here
 * why it drops it (Q5 in docs/INVARIANTS-CLIENT-MODEL.md).
 *
 * The app machine's config is data, so this walks it: the events `idle`
 * handles (its own and the root's) are the ones a user, the viewport or the
 * stream can send at any moment. Q5 was fixed three times in three layers
 * because `reconnecting` silently took no command while `idle` did. Now a
 * state that drops one of them must list it in `DROPS` with its reason, and
 * a new state, or a new event on `idle`, fails here until someone decides.
 */

import { describe, it, expect } from 'vitest';
import type { AnyStateNode } from 'xstate';
import { appMachine } from '../appMachine';

const NO_FRAME =
  'nothing is on screen before the first frame, so no pane, dialog or answer can name it';
const NO_SESSION_DETACHED =
  'the session is gone: the detached screen offers a new one, and a key has no pane to reach';
const NO_SESSION_FATAL =
  'the backend gave up for good: the page needs a reload, and nothing held would ever be sent';
const SAME_OUTAGE =
  'a failed attempt is the outage already being shown: the notice delay keeps counting from the first drop';
const OUTAGE_ERRORS =
  'an op that fails while the stream is down fails for the outage the reconnect notice already shows';
const NO_STREAM = 'no stream is open: what the server streams cannot arrive until the state leaves';

/** Each idle-only event a frameless or sessionless state has no use for. */
const UI_EVENTS = [
  'ACTIVITY_GO',
  'ACTIVITY_GO_MOST_URGENT',
  'ACTIVITY_LOADED',
  'ANSWER_ASK',
  'ANSWER_QUESTION',
  'ANSWER_VISIBLE_ASKS',
  'ASK_KEY',
  'BLUR_SIDEBAR',
  'CALL_PREVIEW_METHOD',
  'CLOSE_FLOAT',
  'CLOSE_GUARDS_ANSWERED',
  'CLOSE_PANE',
  'CONFIRM_CLOSE',
  'COPY_LAST_OUTPUT',
  'COPY_MODE_CHUNK_FAILED',
  'COPY_MODE_CHUNK_LOADED',
  'COPY_MODE_COPIED_EXIT',
  'COPY_MODE_CURSOR_MOVE',
  'COPY_MODE_KEY',
  'COPY_MODE_LINE_SELECT',
  'COPY_MODE_MOUSE_COPY',
  'COPY_MODE_SCROLL',
  'COPY_MODE_SEARCH_NOTICE_CLEAR',
  'COPY_MODE_SELECTION_CLEAR',
  'COPY_MODE_SELECTION_START',
  'COPY_MODE_WORD_SELECT',
  'COPY_MODE_YANK',
  'COPY_SELECTION',
  'DRAG_START',
  'DRAG_STATE_UPDATE',
  'ENTER_COPY_MODE',
  'ENTER_SCROLL_MODE',
  'EXIT_COPY_MODE',
  'EXIT_SCROLL_MODE',
  'FOCUS_SIDEBAR',
  'KEEP_PREVIEW_VIEW',
  'KEY_PRESS',
  'MINIMIZE_FLOAT',
  'MOVE_ASK_SELECTION',
  'MOVE_PANE_TO_TAB',
  'PROMPT_JUMP',
  'PROMPT_MARKS_LOADED',
  'REFRESH_ACTIVITY',
  'RESIZE_ANSWERED',
  'RESIZE_COMPLETED',
  'RESIZE_START',
  'RESIZE_STATE_UPDATE',
  'SELECT_ALL_SCROLLBACK',
  'SELECT_PANE',
  'SELECT_PANE_BY_POSITION',
  'SELECT_TAB',
  'SET_PREVIEW_METHODS',
  'TOGGLE_ACTIVITY',
  'ZOOM_PANE',
] as const;

const each = (events: readonly string[], why: string) =>
  Object.fromEntries(events.map((event) => [event, why]));

/** State → event → why it drops what `idle` takes. A state's entry covers its children. */
const DROPS: Record<string, Record<string, string>> = {
  connecting: {
    ...each(UI_EVENTS, NO_FRAME),
    TMUX_MODEL_UPDATE: NO_FRAME,
    TMUX_STATE_UPDATE: NO_FRAME,
  },
  reconnecting: {
    TMUX_ERROR: OUTAGE_ERRORS,
    TMUX_RECONNECTING: SAME_OUTAGE,
  },
  detached: {
    ...each(UI_EVENTS, NO_SESSION_DETACHED),
    DISPATCH_OP: NO_SESSION_DETACHED,
    SEND_TMUX_COMMAND: NO_SESSION_DETACHED,
    TMUX_ERROR: NO_SESSION_DETACHED,
    TMUX_MODEL_UPDATE: NO_SESSION_DETACHED,
  },
  disconnected: {
    ...each(UI_EVENTS, NO_SESSION_FATAL),
    DISPATCH_OP: NO_SESSION_FATAL,
    SEND_TMUX_COMMAND: NO_SESSION_FATAL,
    TMUX_ERROR: NO_SESSION_FATAL,
    TMUX_MODEL_UPDATE: NO_STREAM,
    TMUX_STATE_UPDATE: NO_STREAM,
  },
};

type Handler = { target?: unknown; actions?: unknown } | string | undefined;

/** A transition does something: it goes somewhere or runs an action. `{}` is a drop. */
const acts = (handler: Handler | Handler[]): boolean =>
  (Array.isArray(handler) ? handler : [handler]).some(
    (h) =>
      typeof h === 'string' ||
      (h !== undefined &&
        (h.target !== undefined ||
          (h.actions !== undefined && !(Array.isArray(h.actions) && h.actions.length === 0)))),
  );

const ownOn = (node: AnyStateNode): Record<string, Handler | Handler[]> =>
  (node.config.on ?? {}) as Record<string, Handler | Handler[]>;

/** The nearest handler for `event` from `node` up to the root, as XState picks it. */
const handlerFor = (node: AnyStateNode, event: string): Handler | Handler[] => {
  for (let n: AnyStateNode | undefined = node; n; n = n.parent) {
    const on = ownOn(n);
    if (event in on) return on[event];
  }
  return undefined;
};

const states = (node: AnyStateNode): AnyStateNode[] =>
  Object.values(node.states).flatMap((child) => [child, ...states(child)]);
const leaves = states(appMachine.root).filter(
  (n) => n.type !== 'final' && Object.keys(n.states).length === 0,
);
const topLevel = (node: AnyStateNode) => node.path[0];

/** What the connected state takes: its own events and the root's that it does not override. */
const idle = appMachine.root.states.idle;
const ALWAYS_ACCEPTED = [
  ...new Set([...Object.keys(ownOn(idle)), ...Object.keys(ownOn(appMachine.root))]),
]
  .filter((event) => acts(handlerFor(idle, event)))
  .sort();

describe('connection lifecycle policy', () => {
  it('every state handles each event the connected state takes, or lists why it drops it', () => {
    const unlisted = leaves.flatMap((leaf) =>
      ALWAYS_ACCEPTED.filter(
        (event) => !acts(handlerFor(leaf, event)) && DROPS[topLevel(leaf)]?.[event] === undefined,
      ).map((event) => `${leaf.path.join('.')} drops ${event}`),
    );
    expect(unlisted).toEqual([]);
  });

  it('every listed drop is one the machine makes, and names a state it has', () => {
    const known = new Set(leaves.map(topLevel));
    const stale = Object.entries(DROPS).flatMap(([state, drops]) =>
      known.has(state)
        ? Object.keys(drops)
            .filter((event) =>
              leaves
                .filter((leaf) => topLevel(leaf) === state)
                .some((leaf) => !ALWAYS_ACCEPTED.includes(event) || acts(handlerFor(leaf, event))),
            )
            .map((event) => `${state} handles ${event}`)
        : [`no state ${state}`],
    );
    expect(stale).toEqual([]);
  });

  it('takes the commands, ops and sizes in every state that has a stream or is getting it back', () => {
    for (const state of ['connecting', 'idle', 'reconnecting']) {
      const node = appMachine.root.states[state];
      for (const event of ['SEND_TMUX_COMMAND', 'DISPATCH_OP', 'SET_TARGET_SIZE']) {
        expect(acts(handlerFor(node, event)), `${state} takes ${event}`).toBe(true);
      }
    }
  });
});
