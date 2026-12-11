/**
 * Motion checks for the app's chrome: menus and the tab preview, the
 * tooltip, a toast, a drawer, the focus cue, the copy flash, a zoom
 * undone mid-flight, and a close cut short by another or under reduced
 * motion (`closeChecks.ts`). Each runs the motion through
 * the app's user path and steps the app's own CSS animation or transition
 * against the reference written in `motionReference.ts`, the same timing and
 * from/to the `Every motion` page's demo plays (`stepCheck.ts`).
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { FixtureApp } from '../FixtureHarness';
import { asFixture } from '../fixtures/FixtureAdapter';
import threeTabs from '../fixtures/gen/three-tabs.json';
import floats from '../fixtures/gen/float-and-drawer.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import zoom from '../fixtures/gen/ui-check-zoom.json';
import panes from '../fixtures/gen/panes.json';
import { tabButton } from '../tabPreviewHelpers';
import type { Timeline } from 'animejs';
import { move } from './motionEntry';
import {
  COPY_FLASH,
  DRAWER_LEFT_MOVES,
  DRAWER_SLIDE,
  FLOAT_FADE,
  FOCUS_IN,
  MENU_IN,
  MENU_OUT,
  TOAST_IN,
  TOAST_MOVES,
  TOOLTIP_MOVES,
  TRANSITION_ACTIVE,
  TRANSITION_FAST,
  TRANSITION_LAYOUT,
  TRANSITION_NORMAL,
} from './motionReference';
import { runNoMotionCheck, runStepCheck } from './stepCheck';
import { storyApp } from '../storyApp';
import { alphaOf, getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';
import { turnAnimationsOff } from './motionCheck';
import { runZoomInterrupt } from './zoomInterrupt';
import { runCloseInterrupt, runReducedClose } from './closeChecks';

const meta: Meta<typeof FixtureApp> = {
  title: 'UI checks/Motion steps',
  component: FixtureApp,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The app’s chrome motions held to the `Every motion` page: each motion runs through its user path, and the app’s own CSS animation or transition is paused and set to eleven points of its timing, each compared with the reference timeline seeked to the same time.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const named = (name: string) => (a: Animation) =>
  a instanceof CSSAnimation && a.animationName === name;

/** Typed at the pane's prompt, as a person runs a command. */
const typeAtPrompt = async (command: string) => {
  await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));
  await userEvent.keyboard(`${command}{Enter}`);
};

/** The tab preview of `alpha`, once a rest on its tab has opened it. */
async function previewOfAlpha(canvasElement: HTMLElement): Promise<HTMLElement> {
  const alpha = await waitFor(() => tabButton(canvasElement, 'alpha'));
  await userEvent.hover(alpha);
  return alpha;
}

const TABS = { fixture: asFixture(threeTabs), start: 'charlie-active' };

export const MenuOpens: Story = {
  tags: ['nightly'],
  args: TABS,
  play: ({ canvasElement }) =>
    runStepCheck({
      act: () => previewOfAlpha(canvasElement).then(() => undefined),
      pick: named('floating-surface-in'),
      reference: (stand, tl) => move(tl, stand, MENU_IN, TRANSITION_NORMAL),
      props: ['opacity', 'transform'],
    }),
};

export const MenuCloses: Story = {
  tags: ['nightly'],
  args: TABS,
  play: async ({ canvasElement }) => {
    const alpha = await previewOfAlpha(canvasElement);
    await waitFor(
      () => expect(document.querySelector('[data-testid="tab-preview"]')).toBeTruthy(),
      { timeout: 5000 },
    );
    await runStepCheck({
      act: () => userEvent.unhover(alpha),
      pick: named('floating-surface-out'),
      reference: (stand, tl) => move(tl, stand, MENU_OUT, TRANSITION_NORMAL),
      props: ['opacity', 'transform'],
    });
  },
};

export const TabPreviewGlides: Story = {
  tags: ['nightly'],
  args: TABS,
  play: async ({ canvasElement }) => {
    await previewOfAlpha(canvasElement);
    await waitFor(
      () => expect(document.querySelector('[data-testid="tab-preview"]')).toBeTruthy(),
      { timeout: 5000 },
    );
    await runStepCheck({
      act: () => userEvent.hover(tabButton(canvasElement, 'bravo')),
      pick: (a) => a instanceof CSSTransition && a.transitionProperty === 'left',
      // From the card's place over alpha to its place over bravo: where the tabs are is the page's.
      reference: (stand, tl, [from, to]) =>
        move(
          tl,
          stand,
          { left: { from: String(from.left), to: String(to.left) } },
          TRANSITION_NORMAL,
        ),
      props: ['left'],
    });
  },
};

export const TooltipAppears: Story = {
  tags: ['nightly'],
  args: TABS,
  play: ({ canvasElement }) =>
    runStepCheck({
      act: async () => {
        const add = await waitFor(() => {
          const el = canvasElement.querySelector<HTMLElement>('.tab-add');
          expect(el).toBeTruthy();
          return el!;
        });
        await userEvent.hover(add);
      },
      pick: named('tooltip-in'),
      reference: (stand, tl) => move(tl, stand, TOOLTIP_MOVES, TRANSITION_FAST),
      props: ['opacity', 'transform'],
    }),
};

export const ToastComesIn: Story = {
  tags: ['nightly'],
  args: { ...TABS, failCommand: (c) => (/^(split|new)/.test(c) ? 'no room for a tab' : false) },
  play: ({ canvasElement }) =>
    runStepCheck({
      act: async () => {
        const add = await waitFor(() => {
          const el = canvasElement.querySelector<HTMLElement>('.tab-add');
          expect(el).toBeTruthy();
          return el!;
        });
        await userEvent.click(add);
      },
      pick: named('snackbar-in'),
      reference: (stand, tl) => move(tl, stand, TOAST_MOVES, TOAST_IN),
      props: ['opacity', 'transform'],
    }),
};

export const DrawerSlidesIn: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(floats),
    start: 'float-closed',
    transitions: [{ match: /^send-keys -t %0 Enter$/, to: 'drawer' }],
  },
  play: () =>
    runStepCheck({
      act: () => typeAtPrompt('tmuxy pane float --left --width 40'),
      pick: named('slide-in-left'),
      reference: (stand, tl) => move(tl, stand, DRAWER_LEFT_MOVES, DRAWER_SLIDE),
      props: ['transform'],
    }),
};

/** A click on a pane's text, as a person moves the focus there. */
const clickPane = async (id: string) => {
  const el = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-pane-id="${id}"] .pane-content`);
    expect(found).toBeTruthy();
    return found!;
  });
  await userEvent.click(el);
};

const FOCUS_ARGS = {
  fixture: asFixture(moves),
  start: 'two',
  transitions: [
    { match: /^select-pane -t %0$/, to: 'left-active' },
    { match: /^select-pane -t %1$/, to: 'two' },
  ],
};

/** The transition of `prop` on the element `target` names. */
const transitionOf = (prop: string, target: string) => (a: Animation) =>
  a instanceof CSSTransition &&
  a.transitionProperty === prop &&
  !!(a.effect as KeyframeEffect).target?.matches(target);

/** A colour's way from one end to the other, as its transition's timing function draws it. */
const eased = (_el: HTMLElement, a: Animation) => a.effect?.getComputedTiming().progress ?? 1;

/** What a colour transition is held to: the focus cue's clock, from one end to the other. */
const ON_THE_CUE = (stand: HTMLElement, tl: Timeline) =>
  move(tl, stand, { opacity: { from: 0, to: 1 } }, TRANSITION_ACTIVE);

export const FocusCue: Story = {
  tags: ['nightly'],
  args: FOCUS_ARGS,
  play: () =>
    runStepCheck({
      act: () => clickPane('%0'),
      pick: (a) =>
        a instanceof CSSTransition &&
        a.transitionProperty === 'opacity' &&
        !!(a.effect as KeyframeEffect).target?.matches('[data-pane-id="%0"] .pane-content'),
      reference: (stand, tl) => move(tl, stand, FOCUS_IN, TRANSITION_ACTIVE),
      props: ['opacity'],
    }),
};

/**
 * The rest of the focus cue, on the text's clock: the outline of the pane
 * the focus moves to, then (the focus moved back) the ground of its header.
 * A colour has no stand-in to draw it the same, so each point holds the
 * colour's way along, as its transition draws it, to the reference's.
 */
export const FocusCueOutline: Story = {
  args: FOCUS_ARGS,
  play: async ({ canvasElement }) => {
    await waitForAnimationsEnabled(await waitFor(() => getPaneLayout(canvasElement)));
    await runStepCheck({
      act: () => clickPane('%0'),
      pick: transitionOf('outline-color', '.pane-layout-item[data-pane-id="%0"]'),
      reference: ON_THE_CUE,
      props: [],
      level: eased,
    });
    // The first move landed and settled, so the second starts from a still header.
    await waitFor(() => {
      expect(document.querySelector('.pane-layout-item[data-pane-id="%0"]')).toHaveClass(
        'pane-active',
      );
      expect(
        document.getAnimations().filter(transitionOf('background-color', '.pane-header')),
      ).toEqual([]);
    });
    await runStepCheck({
      act: () => clickPane('%1'),
      pick: transitionOf('background-color', '[data-pane-id="%1"] .pane-header'),
      reference: ON_THE_CUE,
      props: [],
      level: eased,
    });
  },
};

/** Text copied in copy mode, as a person does it: `prefix [`, a selection, `y`. */
async function copyInCopyMode() {
  await clickPane('%0');
  await userEvent.keyboard('{Control>}a{/Control}[[');
  await waitFor(() => expect(document.querySelector('[data-copy-mode]')).toBeTruthy(), {
    timeout: 5000,
  });
  await userEvent.keyboard('kv0y');
}

const COPIED = "[data-copied='true'] .terminal-selected";

/** 1 while the copied text's wash shows, 0 once it is gone. */
const washShown = (el: HTMLElement) => {
  const shadow = getComputedStyle(el).boxShadow;
  return shadow !== 'none' && alphaOf(shadow) > 0 ? 1 : 0;
};

/** The copy flash, stepped: on from the first frame, off at 300ms of its 450ms clock. */
export const CopyFlash: Story = {
  args: { fixture: asFixture(moves), start: 'left-active' },
  play: () =>
    runStepCheck({
      act: copyInCopyMode,
      pick: (a) => named('copy-flash')(a) && !!(a.effect as KeyframeEffect).target?.matches(COPIED),
      reference: (stand, tl) => {
        tl.set(stand, { opacity: 1 }, 0);
        move(tl, stand, { opacity: { from: 1, to: 0 } }, COPY_FLASH);
      },
      props: [],
      level: washShown,
      twin: true,
    }),
};

/**
 * `@tmuxy-animations off`: the copied text holds a steady wash, with no
 * flash, until copy mode closes (`COPY_FLASH_MS` later: copyMode.copying.test.ts
 * holds the timer).
 */
export const AnimationsOffCopy: Story = {
  args: CopyFlash.args,
  play: async ({ canvasElement }) => {
    const layout = await waitFor(() => getPaneLayout(canvasElement));
    await waitForAnimationsEnabled(layout);
    await turnAnimationsOff(layout);
    await copyInCopyMode();
    const copied = await waitFor(
      () => {
        const el = document.querySelector<HTMLElement>(COPIED);
        expect(el, 'nothing was copied').toBeTruthy();
        return el!;
      },
      { timeout: 5000 },
    );
    expect(washShown(copied), 'the copied text shows no wash').toBe(1);
    expect(copied.getAnimations().filter(named('copy-flash')), 'the wash flashes').toEqual([]);
    await waitFor(() => expect(document.querySelector(COPIED), 'copy mode stays').toBeNull(), {
      timeout: 5000,
    });
  },
};

/** The zoom undone 80ms into its 160ms: every part turns round from where it is drawn, at once. */
export const ZoomOutInterrupted: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(zoom),
    start: 'two',
    transitions: [
      { match: /^resize-pane -t %1 -Z$/, from: 'two', to: 'zoomed' },
      { match: /^resize-pane -t %1 -Z$/, from: 'zoomed', to: 'two' },
    ],
  },
  play: async ({ canvasElement }) => {
    await waitForAnimationsEnabled(await waitFor(() => getPaneLayout(canvasElement)));
    const toggle = () =>
      storyApp().send({ type: 'SEND_TMUX_COMMAND', command: 'resize-pane -t %1 -Z' });
    const off = await runZoomInterrupt(toggle, '%1', '%0', 80);
    expect(off, off.join('\n')).toEqual([]);
  },
};

const killPane = (id: string) =>
  storyApp().send({ type: 'SEND_TMUX_COMMAND', command: `kill-pane -t ${id}` });

/** Three panes; %2 (bottom right) closes to two, then %1 to one. */
const CLOSE_TWICE = {
  fixture: asFixture(panes),
  start: 'three',
  transitions: [
    { match: /^kill-pane -t %2$/, to: 'side-by-side' },
    { match: /^kill-pane -t %1$/, to: 'one' },
  ],
};

/**
 * A second close halfway through the first's 150ms: the first copy goes at
 * once, and the second pane, caught growing into the first's room, folds
 * from where it is drawn, with no jump.
 */
export const CloseInterrupted: Story = {
  tags: ['nightly'],
  args: CLOSE_TWICE,
  play: async ({ canvasElement }) => {
    const layout = await waitFor(() => getPaneLayout(canvasElement));
    await waitForAnimationsEnabled(layout);
    const off = await runCloseInterrupt(layout, killPane, '%2', '%1', 75);
    expect(off, off.join('\n')).toEqual([]);
  },
};

/** Reduced motion: the closed pane's copy fades out where it is, and the pane left takes its room at once. */
export const ReducedMotionClose: Story = {
  tags: ['nightly', 'reduced-motion'],
  args: { ...CLOSE_TWICE, start: 'side-by-side' },
  play: async ({ canvasElement }) => {
    const layout = await waitFor(() => getPaneLayout(canvasElement));
    await waitForAnimationsEnabled(layout);
    const off = await runReducedClose(layout, () => killPane('%1'), '%1', '%0');
    expect(off, off.join('\n')).toEqual([]);
  },
};

const DIVIDER_GLIDE = (a: Animation) =>
  a instanceof CSSTransition &&
  a.transitionProperty === 'left' &&
  !!(a.effect as KeyframeEffect).target?.matches('.resize-divider');

export const DividerMoves: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(moves),
    start: 'left-active',
    transitions: [{ match: /^resize-pane -t %0 -R 8$/, to: 'left-grown' }],
  },
  play: ({ canvasElement }) =>
    runStepCheck({
      act: async () => {
        await waitForAnimationsEnabled(await waitFor(() => getPaneLayout(canvasElement)));
        storyApp().send({ type: 'SEND_TMUX_COMMAND', command: 'resize-pane -t %0 -R 8' });
      },
      pick: DIVIDER_GLIDE,
      reference: (stand, tl, [from, to]) =>
        move(
          tl,
          stand,
          { left: { from: String(from.left), to: String(to.left) } },
          TRANSITION_LAYOUT,
        ),
      props: ['left'],
    }),
};

export const ReducedMotionFloat: Story = {
  tags: ['reduced-motion'],
  args: {
    fixture: asFixture(floats),
    start: 'one',
    transitions: [{ match: /^send-keys -t %0 Enter$/, to: 'float' }],
  },
  play: () =>
    // A fade in place, with no scale: the transform stays none.
    runStepCheck({
      act: () => typeAtPrompt('tmuxy pane float'),
      pick: named('float-fade-in'),
      reference: (stand, tl) => move(tl, stand, { opacity: { from: 0, to: 1 } }, FLOAT_FADE),
      props: ['opacity', 'transform'],
    }),
};

export const ReducedMotionDrawer: Story = {
  tags: ['reduced-motion'],
  args: DrawerSlidesIn.args,
  play: () =>
    runNoMotionCheck({
      act: () => typeAtPrompt('tmuxy pane float --left --width 40'),
      pick: named('slide-in-left'),
      landed: () => !!document.querySelector('.drawer-left .modal-container'),
    }),
};

export const ReducedMotionDivider: Story = {
  tags: ['reduced-motion'],
  args: DividerMoves.args,
  play: ({ canvasElement }) => {
    let from = NaN;
    const divider = () => canvasElement.querySelector<HTMLElement>('.resize-divider');
    return runNoMotionCheck({
      act: async () => {
        await waitForAnimationsEnabled(await waitFor(() => getPaneLayout(canvasElement)));
        from = divider()!.getBoundingClientRect().left;
        storyApp().send({ type: 'SEND_TMUX_COMMAND', command: 'resize-pane -t %0 -R 8' });
      },
      pick: DIVIDER_GLIDE,
      landed: () => divider()!.getBoundingClientRect().left !== from,
    });
  },
};
