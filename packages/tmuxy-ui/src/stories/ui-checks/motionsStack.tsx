/**
 * Pane stacks in the motion list (`motionList.tsx`): a row added and closed,
 * a row dragged out beside the open one and back, a card moved among the
 * cards, and a row of two panes moved as one. Each demo has two stages: the
 * stack as tmux sizes it today (every folded row two rows of its own) for
 * the `App today` side, and the proposed fixed fold area for the mock
 * (`stackScenes.ts`); the steps are `stackDemoSteps.ts`, the proposals
 * `stackProposals.tsx`.
 */

import type { ReactNode } from 'react';
import type { DeskStage } from './mockStages';
import { TERMINAL_GLYPH } from './mockGlyphs';
import { pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { AT_ONCE, PANE_ENTER, PANE_SIZE } from './motionReference';
import {
  CLOSE_FOLD,
  GROUP_GHOST_OPACITY,
  SPLIT_GROW,
  STACK_JOIN,
  STACK_LEAVE,
  STACK_SLIDE,
} from './motionProposals';
import { paneOf, stackScene, type Row, type StackLayout } from './stackScenes';
import type { MockScene } from './UiMock';
import {
  ADD_PROPOSED,
  placeAdd,
  placeOn,
  REMOVE_PROPOSED,
  REORDER_PROPOSED,
  ROW_PROPOSED,
} from './stackDemoSteps';
import './groupGhost.css';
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
const open = (rows: Row[], layout: StackLayout, active = '%3') =>
  stackScene(rows, rows.length - 1, active, layout);

/** A piece over the pane area, hidden until a step shows it. */
const piece = (name: string, inner: ReactNode, className = '') => (
  <div className={`uim-piece ${className}`} data-part={name} style={{ opacity: 0 }}>
    {inner}
  </div>
);

/** A header's glyph and title, as a ghost draws them. */
const face = (title: string) => (
  <div className="uim-head">
    <span className="uim-icon">
      <span className="uim-icon-glyph">{TERMINAL_GLYPH}</span>
    </span>
    <span className="uim-tab-title">
      <span className="uim-title">{title}</span>
    </span>
  </div>
);

const ghostLook = { opacity: GROUP_GHOST_OPACITY };

/** The ghosts and cues every drag stage draws: today's ghost, the proposed ghost pane, ghost card and line. */
const DRAG_PIECES = (
  <>
    {piece('ghost', <div className="uim-ghost uim-fill" />)}
    {piece(
      'leave-ghost',
      <div className="uim-ghost-cue uim-fill" style={ghostLook}>
        {face('tests')}
      </div>,
    )}
    {piece(
      'card-ghost',
      <div className="uim-ghost-cue uim-fill" style={ghostLook}>
        {face('tests')}
      </div>,
    )}
    {piece('slot', null, 'uim-stack-slot')}
  </>
);

const chip = (title: string) => (
  <div className="uim-piece uim-chip" data-part="chip" style={{ opacity: 0 }}>
    {title}
  </div>
);

/** A drag stage: the stack as it starts, its later state as a layer, the pieces and the pointer. */
const dragStage = (
  start: Row[],
  end: MockScene,
  layout: StackLayout,
  title: string,
): DeskStage => ({
  kind: 'desk',
  scene: open(start, layout),
  layers: [end],
  body: DRAG_PIECES,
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
function addStage(layout: StackLayout): DeskStage {
  const end = open([BUILD, LOGS, SHELL, ZSH], layout, '%9');
  const zsh = { ...paneOf(end, '%9'), active: false, cursor: null };
  return {
    kind: 'desk',
    scene: stackScene([BUILD, LOGS, SHELL], 2, '%3', layout, [zsh]),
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
  add: { now: addStage('today'), proposed: addStage('fold') },
  remove: {
    // Today tests swaps with shell, which keeps the keyboard and so opens again, a row higher.
    now: dragStage(
      FOUR,
      stackScene([BUILD, LOGS, SHELL, TESTS], 2, '%3', 'today'),
      'today',
      'tests',
    ),
    proposed: dragStage(FOUR, open([BUILD, LOGS, [...SHELL, ...TESTS]], 'fold'), 'fold', 'tests'),
  },
  reorder: {
    now: dragStage(FOUR, open([BUILD, TESTS, LOGS, SHELL], 'today'), 'today', 'tests'),
    proposed: dragStage(FOUR, open([BUILD, TESTS, LOGS, SHELL], 'fold'), 'fold', 'tests'),
  },
  row: {
    // Today only lint swaps with logs: logs goes into the row, lint folds alone.
    now: dragStage(
      WITH_ROW,
      open([BUILD, row('%4', 'lint'), [LOGS[0], LINT_TEST[1]], SHELL], 'today'),
      'today',
      'lint',
    ),
    proposed: dragStage(
      WITH_ROW,
      open([BUILD, LINT_TEST, LOGS, SHELL], 'fold'),
      'fold',
      'lint | test',
    ),
  },
};

export const PLACES = {
  add: placeAdd,
  remove: placeOn('%2'),
  reorder: placeOn('%2'),
  row: placeOn('%4'),
};

const AREA = 'Pane stacks';
const STACK_SOURCE =
  'bin/tmuxy/stack (tmuxy-cli); collapsible_layout_commands (tmuxy-core layout.rs); .pane-layout-item (styles/pane-layout.css)';
const DRAG_SOURCE = 'machines/drag/dragMachine.ts (SWAP_DWELL_MS, swap-pane -d)';

const ADD: MotionEntry = {
  id: 'stack-add',
  name: 'Row added to a stack',
  area: AREA,
  when: 'A row is added to a stacked tab (`prefix p s`, or `tmuxy pane stack new`): a new full-width row opens at the bottom with the keyboard, and the row that was open folds into the nearest card. The cards make room in the two rows of the fold area.',
  source: STACK_SOURCE,
  timing: SPLIT_GROW,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-add',
    today:
      'the new row grows from the bottom edge; each folded row takes two rows, so the open row shrinks',
    app: PANE_ENTER,
  },
};

const CLOSE: MotionEntry = {
  id: 'stack-close',
  name: 'Row closed in a stack',
  area: AREA,
  when: 'The open row of a stack is closed (`prefix x`): it folds to the bottom edge and fades, and the nearest card opens.',
  source: STACK_SOURCE,
  timing: CLOSE_FOLD,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-add',
    today: 'the closed row goes at once; the row above grows',
    app: PANE_ENTER,
  },
};

const LEAVE: MotionEntry = {
  id: 'stack-leave',
  name: 'Row leaves a stack by a Shift drag',
  area: AREA,
  when: 'Shift held, a folded card is dragged onto the open row: a ghost pane shows the half it would take. On release it opens out of its card into that half, beside the open pane, and the cards left close up.',
  source: DRAG_SOURCE,
  timing: STACK_LEAVE,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-leave',
    today: 'no drop makes a split; resting on the open row swaps the two',
    app: PANE_SIZE,
  },
};

const JOIN: MotionEntry = {
  id: 'stack-join',
  name: 'Pane joins a stack by a Shift drag',
  area: AREA,
  when: 'Shift held, a pane is dragged into the fold area: a ghost card shows where it lands. On release it folds into that card and the other cards make room.',
  source: DRAG_SOURCE,
  timing: STACK_JOIN,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-leave',
    today: 'no drop joins a stack; resting on a row swaps the two',
    app: PANE_SIZE,
  },
};

const REORDER: MotionEntry = {
  id: 'stack-reorder',
  name: 'Card moves in a stack',
  area: AREA,
  when: 'A folded card is dragged up or down among the cards: a line shows where it goes. On release it slides there, and the cards between slide over to make room.',
  source: DRAG_SOURCE,
  timing: STACK_SLIDE,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-reorder',
    today: 'resting on another row swaps the two at once',
    app: AT_ONCE,
  },
};

const ROW_MOVE: MotionEntry = {
  id: 'stack-row',
  name: 'Split row moves in a stack',
  area: AREA,
  when: 'A folded row of two panes side by side is dragged up or down: it moves as one card, its divider and both titles with it, and both panes land together.',
  source: DRAG_SOURCE,
  timing: STACK_SLIDE,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-stack-row',
    today: 'only the dragged pane swaps, at once; the row splits up',
    app: AT_ONCE,
  },
};

/** Steps named after the motions of the list they play. */
const playing = (steps: Step<HTMLElement>[], motions: string[]): Step<HTMLElement>[] =>
  steps.map((step, i) => (motions[i] ? { ...step, motion: motions[i] } : step));

export const STACK_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'stack-add',
    name: 'Add a row to a stack, and close it',
    motions: [ADD, CLOSE],
    steps: playing(ADD_PROPOSED, ['stack-add', 'stack-close']),
    stage: STAGES.add.proposed,
    place: PLACES.add,
  }),
  pieceDemo({
    id: 'stack-leave',
    name: 'Drag a row out of a stack, and back',
    motions: [LEAVE, JOIN],
    steps: playing(REMOVE_PROPOSED, ['stack-leave', 'stack-join']),
    stage: STAGES.remove.proposed,
    place: PLACES.remove,
  }),
  pieceDemo({
    id: 'stack-reorder',
    name: 'Move a card in a stack, and back',
    motions: [REORDER],
    steps: playing(REORDER_PROPOSED, ['stack-reorder', 'stack-reorder']),
    stage: STAGES.reorder.proposed,
    place: PLACES.reorder,
  }),
  pieceDemo({
    id: 'stack-row',
    name: 'Move a split row in a stack, and back',
    motions: [ROW_MOVE],
    steps: playing(ROW_PROPOSED, ['stack-row', 'stack-row']),
    stage: STAGES.row.proposed,
    place: PLACES.row,
  }),
];
