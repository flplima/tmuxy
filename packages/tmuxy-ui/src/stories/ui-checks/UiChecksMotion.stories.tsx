/**
 * UI checks for motion: the mock moves by an anime.js timeline that writes
 * down how the UI should move (motionReference.ts); the app makes the same
 * move through its user path, and every frame it paints is compared with the
 * timeline seeked to that frame's time (motionCheck.ts). The mock plays
 * on the left of the app, so a person sees both move.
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
  glide,
  referenceTimeline,
  unfold,
  type Timing,
} from './motionReference';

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
    />
  ),
  parameters: {
    layout: 'fullscreen',
    docs: {
      story: { inline: false, iframeHeight: 800 },
      description: {
        component:
          'The mock on the left, the app on the right, at 80 columns by 24 rows and scaled to fit the canvas width, making the same move. The mock moves by an anime.js timeline (the reference: duration, easing, from, to); each frame the app paints is compared with the timeline seeked to that frame’s time.',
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
const settle = (ids: string[], timing: Timing) => (m: MockSides) => {
  const tl = referenceTimeline();
  for (const id of ids) glide(tl, m.el(id), m.before(id)!, m.after(id), timing);
  return tl;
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
  reference: (m) => {
    const tl = settle(['%0'], PANE_ENTER)(m);
    glide(tl, m.el('new'), { ...m.before('%0')!, opacity: 0 }, m.after('new'), PANE_ENTER);
    return tl;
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

export const ClosePane: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(panes),
    start: 'side-by-side',
    to: 'one',
    transitions: [{ match: /^kill-pane\b/, to: 'one' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(canvasElement, {
      ids: ['%0'],
      locate: paneLocator([]),
      act: run('kill-pane -t %1'),
      // The closed pane is gone at once; the one left takes its room.
      reference: settle(['%0'], PANE_ENTER),
    }),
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
    runMotionCheck(canvasElement, {
      ids: ['%0', '%1'],
      locate: paneLocator([]),
      act: run('select-pane -t %0'),
      reference: settle(['%0', '%1'], PANE_SIZE),
    }),
};

export const ZoomPane: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(headerOps),
    start: 'two',
    to: 'zoomed',
    transitions: [{ match: /^resize-pane -t %1 -Z$/, from: 'two', to: 'zoomed' }],
  },
  play: ({ canvasElement }) =>
    runMotionCheck(canvasElement, {
      ids: ['%1'],
      locate: paneLocator([]),
      act: run('resize-pane -t %1 -Z'),
      // The zoomed pane grows to fill the grid; the other folds away under it.
      reference: settle(['%1'], PANE_ZOOM),
    }),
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
    runMotionCheck(canvasElement, {
      ids: ['float'],
      locate: (root) =>
        root.querySelector<HTMLElement>('.float-modal .modal-container, .uim-float'),
      // Typed at the prompt, as a person opens one.
      act: async () => {
        await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
        await userEvent.keyboard('tmuxy pane float{Enter}');
      },
      reference: (m) => {
        const tl = referenceTimeline();
        unfold(tl, m.el('float'), FLOAT_APPEAR);
        return tl;
      },
    }),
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
