/**
 * The stack rows `UI checks/Motion` holds the app to (`AddStackRow`,
 * `CloseStackRow`, `StackLeaveByShiftDrag`, `StackJoinByShiftDrag`), over a
 * recording of real ones (`ui-check-stack-rows`): a row added by the
 * command `prefix p s` runs and closed by `kill-pane`, and a card taken out
 * beside the open pane and folded back in by the app's own Shift drag. Every
 * pane that moves is held to one timeline: a row added opens out of the
 * bottom edge while the row that was open folds into the nearest card; a
 * row closed folds back to that edge and fades while the nearest card
 * opens; a Shift drop moves every pane on the pane clock.
 */

import type { Args } from '@storybook/react-vite';
import { asFixture } from '../fixtures/FixtureAdapter';
import stackRows from '../fixtures/gen/ui-check-stack-rows.json';
import { storyApp } from '../storyApp';
import { paneLocator, type MotionCheck } from './motionCheck';
import type { Frame, Locate } from './motionCompare';
import { move } from './motionEntry';
import {
  glide,
  PANE_ENTER,
  PANE_FADE_IN,
  PANE_LEAVE,
  PANE_LEAVE_FADE,
  STACK_JOIN,
  STACK_LEAVE,
} from './motionReference';
import { boxMoves, reversed, settle, type PaneReference } from './paneReferences';
import { dragTo, onBox } from './stackMoveChecks';

const STACK_ROWS = asFixture(stackRows);

/** Each story's recording: the state it starts in, and the command that takes it on. */
export const ROW_ARGS: Record<'add' | 'close' | 'leave' | 'join', Args> = {
  add: {
    fixture: STACK_ROWS,
    start: 'three',
    to: 'four',
    transitions: [{ match: /^tmuxy-stack$/, from: 'three', to: 'four' }],
  },
  close: {
    fixture: STACK_ROWS,
    start: 'four',
    to: 'four',
    mockFrom: 'three',
    transitions: [{ match: /^kill-pane -t %3$/, to: 'three' }],
  },
  leave: {
    fixture: STACK_ROWS,
    start: 'four',
    to: 'left',
    transitions: [{ match: /^tmuxy-stack-leave %2 %3 right$/, to: 'left' }],
  },
  join: {
    fixture: STACK_ROWS,
    start: 'left',
    to: 'back',
    transitions: [{ match: /^tmuxy-stack-join %2 2$/, to: 'back' }],
  },
};

/** The rows there before the row added: the cards, and the row that was open. */
const KEPT = ['%0', '%1', '%2'];
const ROW_IDS = [...KEPT, 'new'];

/** Where a row added comes from, and a row closed goes: its bottom edge, the window's. */
const bottomEdge = (b: Frame) => ({ ...b, top: b.top + b.height, height: 0 });

/**
 * A row added, over the sides of the stack without it (before) and with it
 * (after): it opens out of the bottom edge and fades in over the first half
 * of its growth, the row that was open folds into the nearest card and the
 * cards step back, all on the pane clock.
 */
const addRow: PaneReference = (m, tl, at = 0) => {
  for (const id of KEPT) glide(tl, m.el(id), m.before(id)!, m.after(id), PANE_ENTER, at);
  const end = m.after('new');
  move(tl, m.el('new'), boxMoves(bottomEdge(end), end), PANE_ENTER, at);
  move(tl, m.el('new'), { opacity: { from: 0, to: 1 } }, PANE_FADE_IN, at);
};

/** The row closed, over the same sides: it folds to the bottom edge and fades, the nearest card opens. */
const closeRow: PaneReference = (m, tl, at = 0) => {
  for (const id of KEPT) glide(tl, m.el(id), m.after(id), m.before(id)!, PANE_LEAVE, at);
  const end = m.after('new');
  move(tl, m.el('new'), boxMoves(end, bottomEdge(end)), PANE_LEAVE, at);
  move(tl, m.el('new'), { opacity: { from: 1, to: 0 } }, PANE_LEAVE_FADE, at);
};

const run = (command: string) => () => {
  storyApp().send({ type: 'SEND_TMUX_COMMAND', command });
};

/** `prefix p s`'s command: `%3` opens at the bottom with the keyboard. */
export const ADD_ROW: MotionCheck = {
  label: 'add a row',
  ids: ROW_IDS,
  locate: paneLocator(KEPT),
  act: run('tmuxy-stack'),
  reference: addRow,
  back: { label: 'close it', timing: PANE_LEAVE, reference: closeRow },
};

/** The row closed, as the app draws it: a pane until it is closed, then its still copy. */
const closingLocator: Locate = (root, id) =>
  paneLocator(KEPT)(root, id) ??
  (id === 'new' ? root.querySelector<HTMLElement>('.pane-leaving') : null);

/** `prefix x` on the open row `%3`. */
export const CLOSE_ROW: MotionCheck = {
  label: 'close the row',
  ids: ROW_IDS,
  locate: closingLocator,
  act: run('kill-pane -t %3'),
  reference: closeRow,
  back: { label: 'add it again', timing: PANE_ENTER, reference: addRow },
};

const LEAVE_IDS = ['%2', '%3', '%0', '%1'];

/** The card `%2` Shift-dragged onto the right half of the open pane `%3`, let go on its ghost. */
export const LEAVE_ROW: MotionCheck = {
  label: 'take the card out',
  ids: LEAVE_IDS,
  locate: paneLocator([]),
  act: dragTo('%2', () => onBox('%3', 0.8, 0.5), '.pane-leave-ghost', true),
  reference: settle(LEAVE_IDS, STACK_LEAVE),
  back: {
    label: 'fold it back',
    timing: STACK_JOIN,
    reference: (m, tl, at) => settle(LEAVE_IDS, STACK_JOIN)(reversed(m), tl, at),
  },
};

const JOIN_IDS = ['%2', '%3'];

/**
 * `%2`, beside `%3` in the open row, Shift-dragged into the fold area at
 * the open row's edge (the slot after the last card), let go on its ghost
 * card once the cards have made room: only it and `%3` move on release.
 */
export const JOIN_ROW: MotionCheck = {
  label: 'fold it back',
  ids: JOIN_IDS,
  locate: paneLocator([]),
  act: dragTo(
    '%2',
    () => ({ x: onBox('%0', 0.5, 0).x, y: onBox('%3', 0, 0, -1).y }),
    '.pane-stack-ghost',
    true,
  ),
  reference: settle(JOIN_IDS, STACK_JOIN),
  back: {
    label: 'take it out',
    timing: STACK_LEAVE,
    reference: (m, tl, at) => settle(JOIN_IDS, STACK_LEAVE)(reversed(m), tl, at),
  },
};
