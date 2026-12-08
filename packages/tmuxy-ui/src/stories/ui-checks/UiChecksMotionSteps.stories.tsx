/**
 * Motion checks for the app's chrome: menus and the tab preview, the
 * tooltip, a toast, a drawer and the focus cue. Each runs the motion through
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
import { tabButton } from '../tabPreviewHelpers';
import { move } from './motionEntry';
import {
  DRAWER_LEFT_MOVES,
  DRAWER_SLIDE,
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
import { getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';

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

export const FocusCue: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(moves),
    start: 'two',
    transitions: [{ match: /^select-pane -t %0$/, to: 'left-active' }],
  },
  play: () =>
    runStepCheck({
      act: async () => {
        const left = await waitFor(() => {
          const el = document.querySelector<HTMLElement>('[data-pane-id="%0"] .pane-content');
          expect(el).toBeTruthy();
          return el!;
        });
        await userEvent.click(left);
      },
      pick: (a) =>
        a instanceof CSSTransition &&
        a.transitionProperty === 'opacity' &&
        !!(a.effect as KeyframeEffect).target?.matches('[data-pane-id="%0"] .pane-content'),
      reference: (stand, tl) => move(tl, stand, FOCUS_IN, TRANSITION_ACTIVE),
      props: ['opacity'],
    }),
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
    runNoMotionCheck({
      act: () => typeAtPrompt('tmuxy pane float'),
      pick: named('float-appear'),
      landed: () => !!document.querySelector('.float-modal .modal-container'),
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
