/**
 * Pane stacks in the motion list (`motionList.tsx`): a row added and closed,
 * a card moved among the cards, and a row of two panes moved as one. Each demo's stage is on the
 * fixed fold area the app draws (`stackScenes.ts`); the steps are
 * `stackDemoSteps.ts`.
 */

import type { ReactNode } from 'react';
import type { DeskStage } from './mockStages';
import { pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { PANE_ENTER, PANE_LEAVE, STACK_SLIDE } from './motionReference';
import { paneOf, stackScene, type Row } from './stackScenes';
import type { MockScene } from './UiMock';
import { ADD_STEPS, placeAdd, placeOn, REORDER_STEPS, ROW_STEPS } from './stackDemoSteps';
import './stackDemo.css';

const row = (id: string, title: string): Row => [{ id, title }];
const BUILD = row('%0', 'build');
const LOGS = row('%1', 'logs');
const TESTS = row('%2', 'tests');
const SHELL = row('%3', 'shell');
const ZSH = row('%9', 'zsh');
const LINT_TEST: Row = [
  { id: '%4', title: 'lint' },
  { id: '%5', title: 'test' },
];

/** A stack with its last row open, the keyboard on `active`. */
const open = (rows: Row[], active = '%3') => stackScene(rows, rows.length - 1, active);

/** A piece over the pane area, hidden until a step shows it. */
const piece = (name: string, inner: ReactNode, className = '') => (
  <div className={`uim-piece ${className}`} data-part={name} style={{ opacity: 0 }}>
    {inner}
  </div>
);

const chip = (title: string) => (
  <div className="uim-piece uim-chip" data-part="chip" style={{ opacity: 0 }}>
    {title}
  </div>
);

/** A drag stage: the stack as it starts, its later state as a layer, the line and the pointer. */
const dragStage = (start: Row[], end: MockScene, title: string): DeskStage => ({
  kind: 'desk',
  scene: open(start),
  layers: [end],
  body: piece('slot', null, 'uim-stack-slot'),
  over: chip(title),
  pointer: 'arrow',
});

/** The keys a step presses, each a cap. */
const keyCaps = (name: string, keys: string[]) =>
  piece(
    name,
    keys.map((k) => <kbd key={k}>{k}</kbd>),
    'uim-keys-cue',
  );

/** The add stage: the stack, the new row drawn hidden, and the stack once it is added. */
function addStage(): DeskStage {
  const end = open([BUILD, LOGS, SHELL, ZSH], '%9');
  const zsh = { ...paneOf(end, '%9'), active: false, cursor: null };
  return {
    kind: 'desk',
    scene: stackScene([BUILD, LOGS, SHELL], 2, '%3', [zsh]),
    layers: [end],
    over: (
      <>
        {keyCaps('keys-add', ['prefix', 'p', 's'])}
        {keyCaps('keys-close', ['prefix', 'x'])}
      </>
    ),
  };
}

const FOUR = [BUILD, LOGS, TESTS, SHELL];
const WITH_ROW = [BUILD, LOGS, LINT_TEST, SHELL];

export const STAGES = {
  add: addStage(),
  reorder: dragStage(FOUR, open([BUILD, TESTS, LOGS, SHELL]), 'tests'),
  row: dragStage(WITH_ROW, open([BUILD, LINT_TEST, LOGS, SHELL]), 'lint | test'),
};

export const PLACES = {
  add: placeAdd,
  reorder: placeOn('%2'),
  row: placeOn('%4'),
};

const AREA = 'Pane stacks';
const STACK_SOURCE =
  'bin/tmuxy/stack (tmuxy-cli); collapsible_layout_commands (tmuxy-core layout/stack.rs); .pane-layout-item (styles/pane-layout.css)';
const MOVE_SOURCE =
  'domain/stackDrag.ts (the slot); machines/drag/layoutDrop.ts (the line, tmuxy-layout-drop); layout::row_move (tmuxy-core); .pane-stack-card (styles/pane-look.css)';

const ADD: MotionEntry = {
  id: 'stack-add',
  name: 'Row added to a stack',
  area: AREA,
  when: 'A row is added to a stacked tab (`prefix p s`): a new full-width row opens at the bottom with the keyboard, and the row that was open folds into the nearest card. The cards make room in the two rows of the fold area.',
  source: STACK_SOURCE,
  timing: PANE_ENTER,
  checked: 'app',
};

const CLOSE: MotionEntry = {
  id: 'stack-close',
  name: 'Row closed in a stack',
  area: AREA,
  when: 'The open row of a stack is closed (`prefix x`): it folds to the bottom edge and fades, and the nearest card opens.',
  source: STACK_SOURCE,
  timing: PANE_LEAVE,
  checked: 'app',
};

const REORDER: MotionEntry = {
  id: 'stack-reorder',
  name: 'Card moves in a stack',
  area: AREA,
  when: 'A folded card is dragged up or down among the cards: a line shows where it goes. On release it slides there, and the cards between slide over to make room.',
  source: MOVE_SOURCE,
  timing: STACK_SLIDE,
  checked: 'app',
};

const ROW_MOVE: MotionEntry = {
  id: 'stack-row',
  name: 'Split row moves in a stack',
  area: AREA,
  when: 'A folded row of two panes side by side is dragged up or down: it moves as one card, its divider and both titles with it, and both panes land together.',
  source: MOVE_SOURCE,
  timing: STACK_SLIDE,
  checked: 'app',
};

/** Steps named after the motions of the list they play. */
const playing = (steps: Step<HTMLElement>[], motions: string[]): Step<HTMLElement>[] =>
  steps.map((step, i) => (motions[i] ? { ...step, motion: motions[i] } : step));

export const STACK_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'stack-add',
    name: 'Add a row to a stack, and close it',
    motions: [ADD, CLOSE],
    steps: playing(ADD_STEPS, ['stack-add', 'stack-close']),
    stage: STAGES.add,
    place: PLACES.add,
  }),
  pieceDemo({
    id: 'stack-reorder',
    name: 'Move a card in a stack, and back',
    motions: [REORDER],
    steps: playing(REORDER_STEPS, ['stack-reorder', 'stack-reorder']),
    stage: STAGES.reorder,
    place: PLACES.reorder,
  }),
  pieceDemo({
    id: 'stack-row',
    name: 'Move a split row in a stack, and back',
    motions: [ROW_MOVE],
    steps: playing(ROW_STEPS, ['stack-row', 'stack-row']),
    stage: STAGES.row,
    place: PLACES.row,
  }),
];
