/**
 * The stack rows `UI checks/Motion` holds the app to (`AddStackRow`,
 * `CloseStackRow`), over a recording of real ones (`ui-check-stack-rows`): a
 * row added by the command `prefix p s` runs and closed by `kill-pane`.
 * Every pane that moves is held to one timeline: a row added opens out of
 * the bottom edge while the row that was open folds into the nearest card; a
 * row closed folds back to that edge and fades while the nearest card opens.
 */

import type { Args } from '@storybook/react-vite';
import { asFixture } from '../fixtures/FixtureAdapter';
import stackRows from '../fixtures/gen/ui-check-stack-rows.json';
import { storyApp } from '../storyApp';
import { paneLocator, type MotionCheck } from './motionCheck';
import type { Frame, Locate } from './motionCompare';
import { move } from './motionEntry';
import { glide, PANE_ENTER, PANE_FADE_IN, PANE_LEAVE, PANE_LEAVE_FADE } from './motionReference';
import { boxMoves, type PaneReference } from './paneReferences';

const STACK_ROWS = asFixture(stackRows);

/** Each story's recording: the state it starts in, and the command that takes it on. */
export const ROW_ARGS: Record<'add' | 'close', Args> = {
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
