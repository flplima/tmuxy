/**
 * The pane motions in the motion list (`motionList.tsx`), each demo a cycle
 * over the mock of recorded states: the motion, then the way back.
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import panes from '../fixtures/gen/ui-check-panes.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import stack from '../fixtures/gen/ui-check-stack.json';
import zoom from '../fixtures/gen/ui-check-zoom.json';
import { PANE_ENTER, PANE_SIZE, PANE_ZOOM } from './motionReference';
import {
  closeAfterSplit,
  settle,
  splitReference,
  zoomInReference,
  zoomOutReference,
} from './paneReferences';
import { sceneDemo, type DemoEntry, type MotionEntry } from './motionEntry';

const LAYOUT = 'styles/pane-layout.css';

const SPLIT: MotionEntry = {
  id: 'split',
  name: 'Split',
  area: 'Panes',
  when: 'A pane is split: the new pane grows out of the one it split from, which makes room.',
  source: `--transition-pane-enter (styles.css); .pane-entering, .pane-shifting (${LAYOUT}); the FLIP in components/PaneLayoutMorph.ts`,
  timing: PANE_ENTER,
  checked: 'app',
};

const CLOSE: MotionEntry = {
  id: 'close',
  name: 'Close',
  area: 'Panes',
  when: 'A pane is closed: it is gone at once, and the panes left take its room.',
  source: `--transition-pane-enter (styles.css); .pane-shifting (${LAYOUT}); components/PaneLayoutMorph.ts`,
  timing: PANE_ENTER,
  checked: 'app',
};

const RESIZE: MotionEntry = {
  id: 'resize',
  name: 'Resize',
  area: 'Panes',
  when: 'A pane is resized by a command or a key (a divider drag follows the pointer instead).',
  source: `--transition-pane-size (styles.css); .pane-layout-item (${LAYOUT})`,
  timing: PANE_SIZE,
  checked: 'app',
};

const STACK_TOGGLE: MotionEntry = {
  id: 'stack-toggle',
  name: 'Stack and unstack',
  area: 'Panes',
  when: 'A tab’s rows are stacked (`prefix p S`, or the tab menu): every row but the active one folds to its header. Toggled again, the rows even out.',
  source: `--transition-pane-size (styles.css); .pane-layout-item (${LAYOUT}); the server's relayout (collapsible_layout_commands, tmuxy-core layout.rs)`,
  timing: PANE_SIZE,
  checked: 'documented',
};

const STACK: MotionEntry = {
  id: 'stack',
  name: 'Stack row opens',
  area: 'Panes',
  when: 'The focus moves to another row of a stack: that row opens, the one left folds to its header.',
  source: `--transition-pane-size (styles.css); .pane-layout-item (${LAYOUT})`,
  timing: PANE_SIZE,
  checked: 'app',
};

const ZOOM_IN: MotionEntry = {
  id: 'zoom-in',
  name: 'Zoom in',
  area: 'Panes',
  when: 'A pane is zoomed: it grows to fill the grid, the others fold into the grid’s centre, shrinking to 0.4 and fading.',
  source: `--transition-pane-zoom, --zoom-collapse-scale (styles.css); .pane-zoom-collapsing (${LAYOUT}); flipZoom in components/paneWrapperHooks.ts`,
  timing: PANE_ZOOM,
  checked: 'app',
};

const ZOOM_OUT: MotionEntry = {
  id: 'zoom-out',
  name: 'Zoom out',
  area: 'Panes',
  when: 'The zoom is undone: the pane shrinks back, the others unfold out of the grid’s centre, from 0.4, and fade in.',
  source: `--transition-pane-zoom (styles.css); .pane-zoom-expanding (${LAYOUT}); components/paneWrapperHooks.ts`,
  timing: PANE_ZOOM,
  checked: 'app',
};

const BOTH = ['%0', '%1'];

export const PANE_DEMOS: DemoEntry[] = [
  sceneDemo({
    id: 'split-close',
    name: 'Split, then close',
    motions: [SPLIT, CLOSE],
    fixture: asFixture(panes),
    show: 'side-by-side',
    states: ['one', 'side-by-side'],
    steps: [
      {
        label: 'split',
        timing: PANE_ENTER,
        motion: 'split',
        play: (s, tl, at) => splitReference(s.sides('one', 'side-by-side'), tl, at),
      },
      {
        label: 'close',
        timing: PANE_ENTER,
        motion: 'close',
        play: (s, tl, at) => closeAfterSplit(s.sides('one', 'side-by-side'), tl, at),
      },
    ],
  }),
  sceneDemo({
    id: 'resize',
    name: 'Resize',
    motions: [RESIZE],
    fixture: asFixture(moves),
    show: 'left-grown',
    states: ['left-active', 'left-grown'],
    steps: [
      {
        label: 'resize',
        timing: PANE_SIZE,
        motion: 'resize',
        play: (s, tl, at) => settle(BOTH, PANE_SIZE)(s.sides('left-active', 'left-grown'), tl, at),
      },
      {
        label: 'resize back',
        timing: PANE_SIZE,
        note: 'the same transition, the other way',
        play: (s, tl, at) => settle(BOTH, PANE_SIZE)(s.sides('left-grown', 'left-active'), tl, at),
      },
    ],
  }),
  sceneDemo({
    id: 'stack',
    name: 'Stack, move through it, unstack',
    motions: [STACK_TOGGLE, STACK],
    fixture: asFixture(stack),
    show: 'top-open',
    states: ['evened', 'top-open', 'bottom-open'],
    steps: [
      ['stack', 'stack-toggle', 'evened', 'top-open'],
      ['open the lower row', 'stack', 'top-open', 'bottom-open'],
      ['open the upper row', 'stack', 'bottom-open', 'top-open'],
      ['unstack', 'stack-toggle', 'top-open', 'evened'],
    ].map(([label, motion, from, to]) => ({
      label,
      timing: PANE_SIZE,
      motion,
      play: (s, tl, at) => settle(BOTH, PANE_SIZE)(s.sides(from, to), tl, at),
    })),
  }),
  sceneDemo({
    id: 'zoom',
    name: 'Zoom in, then out',
    motions: [ZOOM_IN, ZOOM_OUT],
    fixture: asFixture(zoom),
    show: 'zoomed',
    states: ['two', 'zoomed'],
    steps: [
      {
        label: 'zoom in',
        timing: PANE_ZOOM,
        motion: 'zoom-in',
        play: (s, tl, at) => zoomInReference(s.sides('two', 'zoomed'), tl, at),
      },
      {
        label: 'zoom out',
        timing: PANE_ZOOM,
        motion: 'zoom-out',
        play: (s, tl, at) => zoomOutReference(s.sides('zoomed', 'two'), tl, at),
      },
    ],
  }),
];
