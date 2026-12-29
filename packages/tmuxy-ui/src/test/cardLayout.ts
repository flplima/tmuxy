/**
 * A tab whose plugin layout draws three rows of cards over an open pane, at
 * 80 x 24, for the drag tests: the panes as tmux has them (each card a line
 * under its header), the `Drawing` the layout hands the window, and the panes
 * as the app draws them from it. Build, logs and a row of lint | test are
 * cards, shell is open.
 */

import type { TmuxPane } from '../domain/client';
import { viewOfDrawing } from '../domain/layoutDrawing';
import { drawPanes } from '../domain/layoutViews';
import type { PaneTree } from '../domain/wire';
import type { Drawing } from '../domain/wireDrawing';
import { pid, wid } from './wire';

const WINDOW = '@1';

export const CARD_TREE: PaneTree = {
  vertical: true,
  children: [
    pid('%0'),
    pid('%1'),
    { vertical: false, children: [pid('%4'), pid('%5')] },
    pid('%3'),
  ],
};

const tmuxPane = (id: string, x: number, y: number, width: number, height: number) =>
  ({ tmuxId: pid(id), windowId: wid(WINDOW), x, y, width, height }) as TmuxPane;

const TMUX_PANES: TmuxPane[] = [
  tmuxPane('%0', 0, 1, 80, 1),
  tmuxPane('%1', 0, 3, 80, 1),
  tmuxPane('%4', 0, 5, 39, 1),
  tmuxPane('%5', 40, 5, 40, 1),
  tmuxPane('%3', 0, 7, 80, 21),
];

const card = (x: number, y: number, width: number, height: number, inset: [number, number]) => ({
  box: { x, y, width, height },
  inset: { left: inset[0], right: inset[1] },
  opacity: 0.8,
  card: true,
});

/** Where each card is drawn, and the slots between them, in cells of the grid on screen. */
export const CARD_DRAWING: Drawing = {
  looks: {
    0: card(0, 0, 80, 0.375, [12, 12]),
    1: card(0, 0.375, 80, 0.375, [12, 12]),
    4: card(0, 0.75, 39, 1.25, [24, 0]),
    5: card(40, 0.75, 40, 1.25, [0, 24]),
    3: { at: { x: 0, y: 3 } },
  },
  drags: [
    { panes: [0], not: [0, 1] },
    { panes: [1], not: [1, 2] },
    { panes: [4, 5], not: [2, 3] },
  ],
  slots: [
    { place: 0, over: { x: 0, y: 0, width: 80, height: 0.1875 }, along: [0], edge: 'top' },
    { place: 1, over: { x: 0, y: 0.1875, width: 80, height: 0.375 }, along: [1], edge: 'top' },
    { place: 2, over: { x: 0, y: 0.5625, width: 80, height: 0.8125 }, along: [4, 5], edge: 'top' },
    { place: 3, over: { x: 0, y: 1.375, width: 80, height: 1.125 }, along: [3], edge: 'top' },
  ],
};

/** The tab's panes as the app draws them from its layout's drawing. */
export const CARD_PANES: TmuxPane[] = drawPanes(TMUX_PANES, [
  { id: WINDOW, paneTree: CARD_TREE, drawing: CARD_DRAWING },
]);

export const CARD_DRAG = viewOfDrawing(CARD_DRAWING).drag!;
