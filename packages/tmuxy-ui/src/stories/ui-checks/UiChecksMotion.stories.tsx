/**
 * UI checks for motion: the mock moves by an anime.js timeline that writes
 * down how the UI should move (motionReference.ts); the app makes the same
 * move through its user path, and every frame it paints is compared with the
 * timeline seeked to that frame's time (motionCheck.ts). The mock plays
 * on the left of the app, so a person sees both move; once the check is
 * over it replays the motion and its way back in a loop (motionLoop.ts),
 * the app holds its end. Where the mocks are ahead of the app (a
 * close: `motionSpecs.ts`), that loop plays the
 * proposal, for the eye; the check still holds the app to its motion today.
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
import { paneLocator, runMotionCheck, runStillCheck, type MotionCheck } from './motionCheck';
import {
  FLOAT_LEAVE,
  floatClose,
  floatOpen,
  PANE_ENTER,
  PANE_SIZE,
  PANE_ZOOM,
} from './motionReference';
import {
  closeAfterSplit,
  closeReference,
  reversed,
  settle,
  splitReference,
  zoomInReference,
  zoomOutReference,
} from './paneReferences';
import { closeProposed } from './proposalSteps';
import { CLOSE_FOLD } from './motionSpecs';
import { runInterruptCheck } from './interruptCheck';
import { LoopPlayer, livePlayers } from './motionLoop';
import { checkCycle, checkPlayback, setPlayback } from './loopCheck';
import { MotionCatalogue, MotionTable } from './MotionCatalogue';
import { DEMOS, MOTIONS } from './motionList';
import { wholeMockOff } from './mockStages';
import { stepMs } from './motionEntry';
import { pointersOff, widthsOff } from './pointerCheck';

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
          'The mock on the left, the app on the right, at 80 columns by 24 rows and scaled to fit the canvas width, making the same move. The mock moves by an anime.js timeline (the reference: duration, easing, from, to); each frame the app paints is compared with the timeline seeked to that frame’s time. Once the check is over, the mock replays the motion in a loop on a timeline of its own, as a cycle: one second on the start state, the motion, one second on its end, then the motion that brings it back (a split closes again, a zoom zooms back out, a float fades out), so each pass ends where the next begins, with the step in progress named beside it (Pause, and 0.25x, 0.5x or 1x, in Storybook’s toolbar). The close story’s mock draws only the pane left, so it plays its motion and holds. Where the mocks are ahead of the app, the loop plays the proposed motion (the `Every motion` page, Proposed pane motions), while the check holds the app to its motion today. The app on the right made its move once and shows the end state. Under reduced motion the mock shows the end state too, and does not loop.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<Args>;

/** A story's description: the mock on the left plays the proposal, ahead of the app. */
const ahead = (motion: string) => ({
  docs: {
    description: {
      story: `The mock on the left loops the proposed ${motion}, ahead of the app; the check holds the app to its ${motion} today (\`motionReference.ts\`).`,
    },
  },
});

const run = (command: string) => () => {
  storyApp().send({ type: 'SEND_TMUX_COMMAND', command });
};

const SPLIT_ARGS: Args = {
  fixture: asFixture(panes),
  start: 'one',
  to: 'side-by-side',
  transitions: [{ match: /^split-window\b/, to: 'side-by-side' }],
};

/** The new pane opens out of the split side's edge and fades in; the one it split from makes room. The mock closes it again. */
const SPLIT: MotionCheck = {
  label: 'split',
  ids: ['%0', 'new'],
  locate: paneLocator(['%0']),
  act: run('split-window -h'),
  reference: splitReference,
  back: { label: 'close', timing: PANE_ENTER, reference: closeAfterSplit },
};

const RESIZE_ARGS: Args = {
  fixture: asFixture(moves),
  start: 'left-active',
  to: 'left-grown',
  transitions: [{ match: /^resize-pane -t %0 -R 8$/, to: 'left-grown' }],
};

const BOTH = ['%0', '%1'];

/** A resize, and the mock resizes back on the same transition. */
const RESIZE: MotionCheck = {
  label: 'resize',
  ids: BOTH,
  locate: paneLocator([]),
  act: run('resize-pane -t %0 -R 8'),
  reference: settle(BOTH, PANE_SIZE),
  back: {
    label: 'resize back',
    timing: PANE_SIZE,
    reference: (m, tl, at) => settle(BOTH, PANE_SIZE)(reversed(m), tl, at),
  },
};

const ZOOM_ARGS: Args = {
  fixture: asFixture(headerOps),
  start: 'two',
  to: 'zoomed',
  transitions: [{ match: /^resize-pane -t %1 -Z$/, from: 'two', to: 'zoomed' }],
};

export const ClosePane: Story = {
  tags: ['nightly'],
  parameters: ahead('close'),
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
        // The closed pane is gone at once; the one left takes its room. The
        // mock draws only the pane left, so it has no pane to split back
        // out: this loop alone plays its motion and holds.
        label: 'close',
        ids: ['%0'],
        locate: paneLocator([]),
        act: run('kill-pane -t %1'),
        reference: closeReference,
        eye: [{ label: 'close', timing: CLOSE_FOLD, reference: closeProposed }],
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
        label: 'open the upper row',
        ids: BOTH,
        locate: paneLocator([]),
        act: run('select-pane -t %0'),
        reference: settle(BOTH, PANE_SIZE),
        back: {
          label: 'open the lower row',
          timing: PANE_SIZE,
          reference: (m, tl, at) => settle(BOTH, PANE_SIZE)(reversed(m), tl, at),
        },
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
        label: 'zoom in',
        ids: ['%1', '%0'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        reference: zoomInReference,
        back: {
          label: 'zoom out',
          timing: PANE_ZOOM,
          reference: (m, tl, at) => zoomOutReference(reversed(m), tl, at),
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
        label: 'zoom out',
        ids: ['%1', '%0'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        reference: zoomOutReference,
        back: {
          label: 'zoom in',
          timing: PANE_ZOOM,
          reference: (m, tl, at) => zoomInReference(reversed(m), tl, at),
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
        label: 'appear',
        ids: ['float'],
        locate: (root) =>
          root.querySelector<HTMLElement>('.float-modal .modal-container, .uim-float'),
        // Typed at the prompt, as a person opens one.
        act: async () => {
          await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
          await userEvent.keyboard('tmuxy pane float{Enter}');
        },
        reference: (m, tl, at) => floatOpen(tl, m.el('float'), at),
        // Closed, it fades back out (`float-leave`), held by `Float motion` CloseFloat.
        back: {
          label: 'close',
          timing: FLOAT_LEAVE,
          reference: (m, tl, at) => floatClose(tl, m.el('float'), at),
        },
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
        label: 'zoom in',
        ids: ['%1'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        reference: () => {},
      },
      'animations-off',
    ),
};

/** Reduced motion: the zoomed pane takes its box at once; the other only fades where it is. */
export const ReducedMotionZoom: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: ZOOM_ARGS,
  play: ({ canvasElement }) =>
    runStillCheck(
      canvasElement,
      {
        label: 'zoom in',
        ids: ['%1', '%0'],
        locate: paneLocator([]),
        act: run('resize-pane -t %1 -Z'),
        reference: () => {},
      },
      'reduced-motion',
      ['%0'],
    ),
};

/** Under reduced motion the boxes land at once; the new pane fades in where it lands. */
export const ReducedMotionSplit: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: SPLIT_ARGS,
  play: ({ canvasElement }) => runStillCheck(canvasElement, SPLIT, 'reduced-motion', ['new']),
};

/**
 * A second split sent as soon as the first one starts moving, so it lands
 * while the pane is still opening, even on a slow runner: that pane is
 * split below. Nothing snaps: every pane stays between where it was first
 * drawn and where it lands, and no frame moves it further than the pane
 * clock could since the frame before (`interruptCheck.ts`). The mock shows
 * where the two splits land.
 */
export const SplitInterrupted: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(panes),
    start: 'one',
    to: 'three',
    transitions: [
      { match: /^split-window -h\b/, to: 'side-by-side' },
      { match: /^split-window -v\b/, to: 'three' },
    ],
  },
  render: ({ fixture, start, to, transitions }) => (
    <UiCheckFrame
      fixture={fixture}
      start={start}
      transitions={transitions}
      scene={sceneFromFixture(fixture, to)}
    />
  ),
  play: ({ canvasElement }) =>
    runInterruptCheck(canvasElement, {
      ids: ['%0', '%1', '%2'],
      locate: paneLocator([]),
      act: run('split-window -h'),
      at: 0,
      then: run('split-window -v'),
      timing: PANE_ENTER,
    }),
};

export const ReducedMotionResize: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: RESIZE_ARGS,
  play: ({ canvasElement }) => runStillCheck(canvasElement, RESIZE),
};

/** What each demo's figure says its loop was built with, against the steps its entry lists. */
function stepsOff(canvasElement: HTMLElement): string[] {
  return DEMOS.flatMap((demo) => {
    const figure = canvasElement.querySelector(`[data-motion-demo="${demo.id}"]`);
    const built = figure?.getAttribute('data-steps');
    const listed = demo.steps.map((s) => `${s.label} ${stepMs(s)}`).join('|');
    return built === listed
      ? []
      : [`${demo.name}: the loop plays "${built}", the page lists "${listed}"`];
  });
}

/** Each motion's timing, against the step of its demo that plays it, and its anchor there. */
function motionsOff(canvasElement: HTMLElement): string[] {
  return DEMOS.flatMap((demo) =>
    demo.motions.flatMap((m) => {
      const step = demo.steps.find((s) => s.motion === m.id);
      const anchor = canvasElement.querySelector(`#motion-${m.id}`);
      const inDemo = anchor?.closest('section')?.querySelector(`[data-motion-demo="${demo.id}"]`);
      return [
        ...(step?.timing.duration === m.timing.duration
          ? []
          : [
              `${m.name}: its demo plays it for ${step?.timing.duration}ms, its timing ${m.timing.duration}ms`,
            ]),
        ...(inDemo ? [] : [`${m.name}: #motion-${m.id} is not on the demo that plays it`]),
      ];
    }),
  );
}

const MONO = 'FiraCode Nerd Font';

/**
 * Every piece of text in a demo's mock, not in the mono font or in a face of
 * it that has not loaded. The pane header's ✕ is left out: it is the
 * browser's control font on purpose, as the app's button is (`uiMock.css`).
 */
function fontsOff(canvasElement: HTMLElement): string[] {
  const texts = [...canvasElement.querySelectorAll<HTMLElement>('[data-motion-demo] .uim *')]
    .filter((el) => !el.closest('.uim-close'))
    .filter((el) =>
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()),
    );
  const off = texts.flatMap((el) => {
    const s = getComputedStyle(el);
    const family = s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const what = `${el.closest('[data-motion-demo]')?.getAttribute('data-motion-demo')} ${el.className || el.tagName} "${el.textContent?.trim().slice(0, 12)}"`;
    if (family !== MONO) return [`${what}: ${family}`];
    return document.fonts.check(`${s.fontWeight} ${s.fontSize} "${MONO}"`)
      ? []
      : [`${what}: ${MONO} ${s.fontWeight} not loaded`];
  });
  // The docs page sets its sans font on every div and span but those under `sb-unstyled`.
  const styled = [...canvasElement.querySelectorAll('[data-motion-demo]:not(.sb-unstyled)')].map(
    (f) => `${f.getAttribute('data-motion-demo')}: the docs page's typography reaches it`,
  );
  return texts.length ? [...new Set(off), ...styled] : ['no text in any demo'];
}

/**
 * The motion catalogue and its table (the `Every motion` docs page) in a story,
 * so the probe scans it and every demo is held to the timings it shows: the
 * loop each one builds plays the steps its entry lists, each motion is a step
 * of its demo on its constant in motionReference.ts, and its anchor lands on
 * that demo; every demo's text is in the mono font, its face loaded (the
 * docs page's own typography must not reach it), every demo draws the
 * whole mock (`wholeMockOff`), each mock is narrower than half the page
 * (`widthsOff`), and each demo a mouse or a finger drives draws a pointer
 * that moves in its pass and ends where it began, while no other demo draws
 * one (`pointersOff`, read by seeking each loop). It runs under reduced
 * motion, so every demo stands still where its first motion ends while axe reads the page: a looping fade caught half
 * way is a contrast the page never keeps. The motion stories above hold the
 * controls to axe and to what they do.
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
    const built = () => canvasElement.querySelectorAll('[data-motion-demo][data-steps]');
    await waitFor(() => expect(built().length).toBe(DEMOS.length), { timeout: 10000 });
    await waitFor(() => expect(livePlayers.size).toBe(DEMOS.length));
    expect(canvasElement.querySelectorAll('tbody tr').length, 'one row per motion').toBe(
      MOTIONS.length,
    );
    const off = [
      ...stepsOff(canvasElement),
      ...motionsOff(canvasElement),
      ...fontsOff(canvasElement),
      ...wholeMockOff(canvasElement),
      ...widthsOff(canvasElement),
      ...pointersOff(canvasElement, livePlayers),
    ];
    // Still again where each first motion ends, for axe.
    livePlayers.forEach((p) => p.showEnd());
    expect(off, off.join('\n')).toEqual([]);
    const note = canvasElement.querySelector('[data-loop-note]');
    expect(note, 'the page says its demos stand still').toBeTruthy();
  },
};

/**
 * The same page, playing: each demo is a cycle (its start held one
 * second, its motion, a one second hold, its way back) that ends as it began, so the
 * next pass goes on without a snap; every hold is still and every step moves
 * from where its constant says it starts to where it ends, and the pass lasts
 * its holds and steps (`checkCycle`, read by seeking each timeline, never by
 * waiting). The toolbar's one setting drives all of its demos at once: Pause
 * holds every demo still, 0.25x stretches every demo's pass four times on its
 * own clock, and Play sets them all going again. It ends with every demo
 * paused where its first motion ends, the still page axe reads (a looping
 * fade caught half way is a contrast the page never keeps).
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
      ...canvasElement.querySelectorAll<HTMLElement>('[data-motion-demo][data-steps] [role=img]'),
    ];
    await waitFor(() => expect(stages().length).toBe(DEMOS.length), { timeout: 10000 });
    await waitFor(() => expect(livePlayers.size).toBe(DEMOS.length));
    const players = [...livePlayers];
    const els = stages();
    // Every loop held still, so the one a cycle check seeks is the only one that moves.
    await setPlayback({ paused: true, speed: 1 });
    const off = players.flatMap((p) => checkCycle(p));
    expect(off, off.join('\n')).toEqual([]);
    await setPlayback({ paused: false, speed: 1 });
    await checkPlayback(players, els);
    livePlayers.forEach((p) => p.showEnd());
  },
};
