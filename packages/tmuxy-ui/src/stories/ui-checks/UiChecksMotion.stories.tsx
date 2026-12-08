/**
 * UI checks for motion: the mock moves by an anime.js timeline that writes
 * down how the UI should move (motionReference.ts); the app makes the same
 * move through its user path, and every frame it paints is compared with the
 * timeline seeked to that frame's time (motionCheck.ts). The mock plays
 * on the left of the app, so a person sees both move; once the check is
 * over it replays the motion in a loop (motionLoop.ts), the app holds its end.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { asFixture, type Fixture, type Transition } from '../fixtures/FixtureAdapter';
import panes from '../fixtures/gen/ui-check-panes.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import stack from '../fixtures/gen/ui-check-stack.json';
import floats from '../fixtures/gen/ui-check-float.json';
import headerOps from '../fixtures/gen/ui-check-zoom.json';
import { storyApp } from '../storyApp';
import { sceneFromFixture } from './mockScene';
import { UiCheckFrame } from './UiCheckFrame';
import {
  paneLocator,
  runMotionCheck,
  runStillCheck,
  type MockSides,
  type MotionCheck,
} from './motionCheck';
import {
  FLOAT_APPEAR,
  PANE_ENTER,
  PANE_SIZE,
  PANE_ZOOM,
  centreOf,
  zoomFold,
  glide,
  unfold,
  type Timing,
} from './motionReference';
import type { Timeline } from 'animejs';
import { LoopPlayer, livePlayers } from './motionLoop';
import { checkPass, checkPlayback, drawn, setPlayback } from './loopCheck';
import { MotionCatalogue, MotionTable } from './MotionCatalogue';
import { MOTIONS } from './motionList';

/** The mock's loop, one per story page: the frame shows its controls, the check hands it a timeline. */
const loop = new LoopPlayer();

type Args = { fixture: Fixture; start: string; to: string; transitions: Transition[] };

const meta: Meta<Args> = {
  title: 'UI checks/Motion',
  render: ({ fixture, start, to, transitions }) => (
    <UiCheckFrame
      fixture={fixture}
      start={start}
      transitions={transitions}
      scene={sceneFromFixture(fixture, to)}
      before={sceneFromFixture(fixture, start)}
      loop={loop}
    />
  ),
  parameters: {
    layout: 'fullscreen',
    docs: {
      story: { inline: false, iframeHeight: 800 },
      description: {
        component:
          'The mock on the left, the app on the right, at 80 columns by 24 rows and scaled to fit the canvas width, making the same move. The mock moves by an anime.js timeline (the reference: duration, easing, from, to); each frame the app paints is compared with the timeline seeked to that frame’s time. Once the check is over, the mock replays the motion in a loop on a timeline of its own, three seconds on the start state before each pass (Pause, and 0.25x, 0.5x or 1x, in Storybook’s toolbar), while the app on the right made its move once and shows the end state. Under reduced motion the mock shows the end state too, and does not loop.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<Args>;

const run = (command: string) => () => {
  storyApp().send({ type: 'SEND_TMUX_COMMAND', command });
};

/** Each pane glides from where it was to where it ends, on one clock. */
const settle = (ids: string[], timing: Timing) => (m: MockSides, tl: Timeline) => {
  for (const id of ids) glide(tl, m.el(id), m.before(id)!, m.after(id), timing);
};

const SPLIT_ARGS: Args = {
  fixture: asFixture(panes),
  start: 'one',
  to: 'side-by-side',
  transitions: [{ match: /^split-window\b/, to: 'side-by-side' }],
};

/** The new pane grows out of the one it split from, from nothing; that one makes room. */
const SPLIT: MotionCheck = {
  ids: ['%0', 'new'],
  locate: paneLocator(['%0']),
  act: run('split-window -h'),
  reference: (m, tl) => {
    settle(['%0'], PANE_ENTER)(m, tl);
    glide(tl, m.el('new'), { ...m.before('%0')!, opacity: 0 }, m.after('new'), PANE_ENTER);
  },
};

const RESIZE_ARGS: Args = {
  fixture: asFixture(moves),
  start: 'left-active',
  to: 'left-grown',
  transitions: [{ match: /^resize-pane -t %0 -R 8$/, to: 'left-grown' }],
};

const RESIZE: MotionCheck = {
  ids: ['%0', '%1'],
  locate: paneLocator([]),
  act: run('resize-pane -t %0 -R 8'),
  reference: settle(['%0', '%1'], PANE_SIZE),
};

const ZOOM_ARGS: Args = {
  fixture: asFixture(headerOps),
  start: 'two',
  to: 'zoomed',
  transitions: [{ match: /^resize-pane -t %1 -Z$/, from: 'two', to: 'zoomed' }],
};

export const ClosePane: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(panes),
    start: 'side-by-side',
    to: 'one',
    transitions: [{ match: /^kill-pane\b/, to: 'one' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(
      canvasElement,
      {
        ids: ['%0'],
        locate: paneLocator([]),
        act: run('kill-pane -t %1'),
        // The closed pane is gone at once; the one left takes its room.
        reference: settle(['%0'], PANE_ENTER),
      },
      loop,
    ),
};

export const StackOpensARow: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(stack),
    start: 'bottom-open',
    to: 'top-open',
    transitions: [{ match: /^select-pane -t %0$/, to: 'top-open' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(
      canvasElement,
      {
        ids: ['%0', '%1'],
        locate: paneLocator([]),
        act: run('select-pane -t %0'),
        reference: settle(['%0', '%1'], PANE_SIZE),
      },
      loop,
    ),
};

export const ZoomPane: Story = {
  tags: ['nightly'],
  args: ZOOM_ARGS,
  play: ({ canvasElement }) =>
    runMotionCheck(
      canvasElement,
      {
        ids: ['%1', '%0'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        // The zoomed pane grows to fill the grid; the other folds into the grid's centre.
        reference: (m, tl) => {
          settle(['%1'], PANE_ZOOM)(m, tl);
          const grid = centreOf(m.after('%1'));
          zoomFold(tl, m.el('%0'), m.before('%0')!, grid, PANE_ZOOM, 'in');
        },
      },
      loop,
    ),
};

export const ZoomOutPane: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(headerOps),
    start: 'zoomed',
    to: 'two',
    transitions: [{ match: /^resize-pane -t %1 -Z$/, from: 'zoomed', to: 'two' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(
      canvasElement,
      {
        ids: ['%1', '%0'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        // The zoomed pane shrinks back; the other unfolds out of the grid's centre.
        reference: (m, tl) => {
          settle(['%1'], PANE_ZOOM)(m, tl);
          const grid = centreOf(m.before('%1')!);
          zoomFold(tl, m.el('%0'), m.after('%0'), grid, PANE_ZOOM, 'out');
        },
      },
      loop,
    ),
};

export const OpenFloat: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(floats),
    start: 'one',
    to: 'float',
    transitions: [{ match: /^send-keys -t %0 Enter$/, to: 'float' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(
      canvasElement,
      {
        ids: ['float'],
        locate: (root) =>
          root.querySelector<HTMLElement>('.float-modal .modal-container, .uim-float'),
        // Typed at the prompt, as a person opens one.
        act: async () => {
          await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
          await userEvent.keyboard('tmuxy pane float{Enter}');
        },
        reference: (m, tl) => unfold(tl, m.el('float'), FLOAT_APPEAR),
      },
      loop,
    ),
};

export const SplitPane: Story = {
  tags: ['nightly'],
  args: SPLIT_ARGS,
  play: ({ canvasElement }) => runMotionCheck(canvasElement, SPLIT, loop),
};

export const ResizePane: Story = {
  tags: ['nightly'],
  args: RESIZE_ARGS,
  play: ({ canvasElement }) => runMotionCheck(canvasElement, RESIZE, loop),
};

/** `@tmuxy-animations off`: the zoomed pane lands on the grid at once. */
export const AnimationsOffZoom: Story = {
  tags: ['nightly'],
  args: ZOOM_ARGS,
  play: ({ canvasElement }) =>
    runStillCheck(
      canvasElement,
      {
        ids: ['%1'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        reference: () => {},
      },
      'animations-off',
    ),
};

export const ReducedMotionSplit: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: SPLIT_ARGS,
  play: ({ canvasElement }) => runStillCheck(canvasElement, SPLIT),
};

export const ReducedMotionResize: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: RESIZE_ARGS,
  play: ({ canvasElement }) => runStillCheck(canvasElement, RESIZE),
};

/**
 * The motion catalogue and its table (the `Every motion` docs page) in a story, so the
 * probe scans it and every demo is held to the timing it shows: the timeline
 * each one builds lasts what its constant in motionReference.ts says. It runs
 * under reduced motion, so every demo stands still at its end while axe reads
 * the page: a looping fade caught half way is a contrast the page never keeps.
 * The motion stories above hold the controls to axe and to what they do.
 */
export const EveryMotionDemo: Story = {
  tags: ['reduced-motion'],
  render: () => (
    <div style={{ background: '#fff', color: '#111', padding: 16, font: '14px sans-serif' }}>
      <MotionTable />
      <MotionCatalogue />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const built = () => canvasElement.querySelectorAll('[data-motion-demo][data-duration]');
    await waitFor(() => expect(built().length).toBe(MOTIONS.length), { timeout: 10000 });
    const off = MOTIONS.flatMap((m) => {
      const figure = canvasElement.querySelector(`[data-motion-demo="${m.id}"]`);
      const lasts = Number(figure?.getAttribute('data-duration'));
      return lasts === m.timing.duration
        ? []
        : [`${m.name}: the demo lasts ${lasts}ms, its timing ${m.timing.duration}ms`];
    });
    expect(off, off.join('\n')).toEqual([]);
    const note = canvasElement.querySelector('[data-loop-note]');
    expect(note, 'the page says its demos stand still').toBeTruthy();
  },
};

/**
 * The same page, playing: each demo's pass holds its start for three
 * seconds, plays, holds its end, and starts again (read by seeking its
 * timeline, not by waiting), and the toolbar's one setting drives all of its
 * demos at once. Pause holds every demo still, 0.25x stretches every demo's pass
 * four times on its own clock, and Play sets them all going again. It ends
 * with every demo paused at its motion's end, the still page axe reads (a
 * looping fade caught half way is a contrast the page never keeps).
 */
export const EveryMotionPlays: Story = {
  tags: ['nightly'],
  render: () => (
    <div style={{ background: '#fff', color: '#111', padding: 16, font: '14px sans-serif' }}>
      <MotionCatalogue />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const stages = () => [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[data-motion-demo][data-duration] [role=img]',
      ),
    ];
    await waitFor(() => expect(stages().length).toBe(MOTIONS.length), { timeout: 10000 });
    await waitFor(() => expect(livePlayers.size).toBe(MOTIONS.length));
    const players = [...livePlayers];
    const els = stages();
    // Every loop held still, so the one a pass check seeks is the only one that moves.
    await setPlayback({ paused: true, speed: 1 });
    const page = () => els.map(drawn).join('\n');
    players.forEach((p) => checkPass(p, page));
    await setPlayback({ paused: false, speed: 1 });
    await checkPlayback(players, els);
    livePlayers.forEach((p) => p.showEnd());
  },
};
