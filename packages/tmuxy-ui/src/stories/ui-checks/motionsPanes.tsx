/**
 * The pane motions in the motion list (`motionList.tsx`), each demo a cycle
 * over the mock of recorded states: the motion, then the way back.
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import panes from '../fixtures/gen/ui-check-panes.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import stack from '../fixtures/gen/ui-check-stack.json';
import zoom from '../fixtures/gen/ui-check-zoom.json';
import {
  PANE_ENTER,
  PANE_FADE_IN,
  PANE_LEAVE,
  PANE_LEAVE_FADE,
  PANE_REFOLD,
  PANE_SIZE,
  PANE_ZOOM,
} from './motionReference';
import {
  closeAfterSplit,
  refoldReference,
  settle,
  splitReference,
  zoomInReference,
  zoomOutReference,
} from './paneReferences';
import { sceneDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import type { SceneStates } from './MotionDemo';
import { glide, press, putPointer, REACH_MS, spot, type Pt } from './pointer';
import { POINTER_WAITS } from './motionReference';

const LAYOUT = 'styles/pane-layout.css';

/** A proposal's steps, each named after the motion of the list it plays, where it plays one. */
const playing = <S,>(steps: Step<S>[], motions: (string | undefined)[]): Step<S>[] =>
  steps.map((step, i) => (motions[i] ? { ...step, motion: motions[i] } : step));

const splitSides = (s: SceneStates) => s.sides('one', 'side-by-side');

/** A split, then the close that runs it back: each opens or folds at the split side's edge. */
const SPLIT_THEN_CLOSE: Step<SceneStates>[] = [
  {
    label: 'split',
    motion: 'split',
    timing: PANE_ENTER,
    note: `the new pane opens out of the split side's edge and fades in over ${PANE_FADE_IN.duration}ms`,
    play: (s, tl, at) => splitReference(splitSides(s), tl, at),
  },
  {
    label: 'close',
    motion: 'close',
    timing: PANE_LEAVE,
    note: `the closed pane folds to its outer edge and fades out over ${PANE_LEAVE_FADE.duration}ms`,
    play: (s, tl, at) => closeAfterSplit(splitSides(s), tl, at),
  },
];

const SPLIT: MotionEntry = {
  id: 'split',
  name: 'Split',
  area: 'Panes',
  when: 'A pane is split: the new pane opens out of the split side’s edge and fades in, while the one it split from makes room.',
  source: `--transition-pane-enter, --transition-pane-fade-in (styles.css); .pane-entering, .pane-shifting (${LAYOUT}); the FLIP in components/PaneLayoutMorph.ts`,
  timing: PANE_ENTER,
  checked: 'app',
};

const CLOSE: MotionEntry = {
  id: 'close',
  name: 'Close',
  area: 'Panes',
  when: 'A pane is closed: it folds to its outer edge and fades out, while the panes left take its room.',
  source: `--transition-pane-leave, --transition-pane-leave-fade (styles.css); .pane-leaving, .pane-shifting (${LAYOUT}); components/paneLeave.ts, components/PaneLayoutMorph.ts`,
  timing: PANE_LEAVE,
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
  source: `--transition-pane-size (styles.css); .pane-layout-item (${LAYOUT}); the server's relayout (collapsible_layout_commands, tmuxy-core layout/stack.rs)`,
  timing: PANE_SIZE,
  checked: 'documented',
};

const STACK: MotionEntry = {
  id: 'stack',
  name: 'Stack row opens',
  area: 'Panes',
  when: 'The focus moves to another row of a stack: that row is in front at once and glides out of its card to the open place, while the one left glides behind it to its own card.',
  source: `--transition-pane-refold, --transition-pane-refold-fade (styles.css); components/paneRefold.ts; the keyframes in styles/pane-look.css`,
  timing: PANE_REFOLD,
  checked: 'app',
};

const ZOOM_IN: MotionEntry = {
  id: 'zoom-in',
  name: 'Zoom in',
  area: 'Panes',
  when: 'A pane is zoomed: it grows to fill the grid, and the others fade where they are, settling a little.',
  source: `--transition-pane-zoom, --transition-pane-zoom-fade, --zoom-collapse-scale (styles.css); .pane-zoom-collapsing (${LAYOUT}); flipZoom in components/paneWrapperHooks.ts`,
  timing: PANE_ZOOM,
  checked: 'app',
};

const ZOOM_OUT: MotionEntry = {
  id: 'zoom-out',
  name: 'Zoom out',
  area: 'Panes',
  when: 'The zoom is undone: the pane shrinks back, and the others fade in where they were, once it has begun to give room.',
  source: `--transition-pane-zoom, --zoom-others-in-delay (styles.css); .pane-zoom-expanding (${LAYOUT}); components/paneWrapperHooks.ts`,
  timing: PANE_ZOOM,
  checked: 'app',
};

const SWAP: MotionEntry = {
  id: 'swap',
  name: 'Swap',
  area: 'Panes',
  when: 'Two panes trade places, by a key or by a drag that rests on another pane (the demo drags): both glide to their new place, the focused one above. Let go, a dragged pane glides from where it was dropped.',
  source: `--transition-pane-size (styles.css); .pane-layout-item, .pane-layout-dragging (${LAYOUT}); animatesGeometry (machines/app/layoutChange.ts); the drop's FLIP in components/paneDropGlide.ts`,
  timing: PANE_SIZE,
  checked: 'app',
};

const BOTH = ['%0', '%1'];

/** The dragged pane's header, where the pointer takes it, and the middles of the two panes. */
function swapSpots(s: SceneStates): [Pt, Pt, Pt] {
  const head = s.el('%0').querySelector('.uim-head')!;
  return [
    spot(s.stage, head),
    spot(s.stage, s.el('%1'), 0.5, 0.5),
    spot(s.stage, s.el('%0'), 0.5, 0.5),
  ];
}

/** Over the other pane, the pointer rests for the swap's dwell before the panes trade places. */
const SWAP_LEAD = REACH_MS + POINTER_WAITS.swapDwell;

/**
 * A swap by a drag: the pointer takes the left pane by its header, rests on
 * the right pane until they trade places, then drags back over the left one
 * for the swap back, and lets go.
 */
/** Two panes trading places: both glide on the resize clock. */
const swapStep = (label: string, from: string, to: string): Step<SceneStates> => ({
  label,
  timing: PANE_SIZE,
  play: (s, tl, at) => settle(BOTH, PANE_SIZE)(s.sides(from, to), tl, at),
});

const SWAP_BY_DRAG: Step<SceneStates>[] = [
  swapStep('swap', 'two', 'swapped'),
  swapStep('swap back', 'swapped', 'two'),
].map((step, i) => ({
  ...step,
  lead: SWAP_LEAD,
  hand: (s, tl, t, at) => {
    const [head, right, left] = swapSpots(s);
    if (i === 0) {
      press(tl, s.stage, true, t);
      glide(tl, s.stage, head, right, REACH_MS, t);
    } else {
      glide(tl, s.stage, right, left, REACH_MS, t);
      press(tl, s.stage, false, at);
      glide(tl, s.stage, left, head, PANE_SIZE.duration, at);
    }
  },
}));

export const PANE_DEMOS: DemoEntry[] = [
  sceneDemo({
    id: 'split-close',
    name: 'Split, then close',
    motions: [SPLIT, CLOSE],
    fixture: asFixture(panes),
    show: 'side-by-side',
    states: ['one', 'side-by-side'],
    steps: SPLIT_THEN_CLOSE,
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
      timing: motion === 'stack' ? PANE_REFOLD : PANE_SIZE,
      motion,
      ...(motion === 'stack' && {
        note: `the row that opens slides out of its card; the other's card comes once its row has slid off`,
      }),
      play: (s, tl, at) =>
        (motion === 'stack' ? refoldReference(BOTH) : settle(BOTH, PANE_SIZE))(
          s.sides(from, to),
          tl,
          at,
        ),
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
  sceneDemo({
    id: 'swap',
    name: 'Swap',
    motions: [SWAP],
    fixture: asFixture(moves),
    show: 'two',
    states: ['two', 'swapped'],
    steps: playing(SWAP_BY_DRAG, ['swap']),
    pointer: 'arrow',
    place: (s) => putPointer(s.stage, swapSpots(s)[0]),
  }),
];
