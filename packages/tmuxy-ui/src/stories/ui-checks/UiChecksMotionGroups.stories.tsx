/**
 * Motion checks for pane groups, over a recording of a real group
 * (`ui-check-group`): a switch between members, and the Shift drags that join
 * a pane to a group and take a member out. Each runs through the user's path
 * (a click on a member's tab; a press, Shift held, a drag and a release) and
 * steps the app's own animation or transition against `motionReference.ts`,
 * the timings the `Every motion` page's group demos play (`stepCheck.ts`).
 * While a Shift drag is over its target, its ghost is held to where the drop
 * puts things: the tab a join makes, the half a leave takes; moved off the
 * target, the ghost goes.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { FixtureApp } from '../FixtureHarness';
import { asFixture } from '../fixtures/FixtureAdapter';
import group from '../fixtures/gen/ui-check-group.json';
import { move } from './motionEntry';
import {
  GROUP_GHOST_OPACITY,
  GROUP_JOIN,
  GROUP_JOIN_FADE,
  GROUP_LEAVE,
  GROUP_LEAVE_FADE,
  GROUP_SWITCH,
  type Timing,
} from './motionReference';
import { runStepCheck, runStepChecks, type StepPick } from './stepCheck';
import { getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';

const meta: Meta<typeof FixtureApp> = {
  title: 'UI checks/Group motion',
  component: FixtureApp,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Pane groups held to the `Every motion` page: a member switched in fades in place; Shift held, a pane dragged onto another shows a ghost of its new tab and folds into it, and a member’s tab dragged out shows a ghost of its pane on the half it takes and opens out of its tab. Each motion is stepped at eleven points against its reference.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const FIXTURE = asFixture(group);

const paneSel = (id: string) => `.pane-layout-item[data-pane-id="${id}"]`;

/** An element once it is drawn: in the DOM with a box. */
const drawn = (selector: string) =>
  waitFor(
    () => {
      const el = document.querySelector<HTMLElement>(selector);
      const r = el?.getBoundingClientRect();
      expect(r && r.width > 0 && r.height > 0, `${selector} is not drawn`).toBe(true);
      return el!;
    },
    { timeout: 8000 },
  );

const centre = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** A mouse event as the browser sends it, with Shift held or not, where the pointer is. */
const mouse = (type: string, at: { x: number; y: number }, shiftKey = true) => {
  const target = document.elementFromPoint(at.x, at.y) ?? document.body;
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      button: 0,
      buttons: type === 'mouseup' ? 0 : 1,
      shiftKey,
    }),
  );
};

/**
 * A press at `from` and a move past the drag threshold, which starts the
 * drag; then a move with Shift held, which makes it a Shift drag (its chip).
 */
async function shiftPress(from: { x: number; y: number }) {
  mouse('mousedown', from, false);
  mouse('mousemove', { x: from.x + 12, y: from.y + 1 }, false);
  await waitFor(() => expect(document.querySelector('.pane-layout-dragging')).toBeTruthy());
  mouse('mousemove', { x: from.x + 14, y: from.y + 2 });
  await drawn('.pane-drag-chip');
}

/** The pointer to `at`, Shift still held. */
const moveTo = (at: { x: number; y: number }) => mouse('mousemove', at);

/** A release where the pointer is, Shift still held. */
const release = (at: { x: number; y: number }) => mouse('mouseup', at);

/** The opacity a ghost is drawn at, once its cue has come in. */
const ghostSettled = (el: HTMLElement) =>
  waitFor(() => expect(Number(getComputedStyle(el).opacity)).toBeCloseTo(GROUP_GHOST_OPACITY, 2), {
    timeout: 5000,
  });

/** A transition on the element `selector` names, of `property`. */
const transitionOn = (selector: string, property: string) => (a: Animation) =>
  a instanceof CSSTransition &&
  a.transitionProperty === property &&
  !!(a.effect as KeyframeEffect).target?.matches(selector);

/** The box's width from the app's own keyframes, on `timing`. */
const widthOn = (selector: string, timing: Timing): StepPick => ({
  pick: transitionOn(selector, 'width'),
  reference: (stand, tl, [from, to]) =>
    move(tl, stand, { width: { from: String(from.width), to: String(to.width) } }, timing),
  props: ['width'],
});

/** The opacity from `from` to `to`, on `timing`. */
const fadeOn = (selector: string, from: number, to: number, timing: Timing): StepPick => ({
  pick: transitionOn(selector, 'opacity'),
  reference: (stand, tl) => move(tl, stand, { opacity: { from, to } }, timing),
  props: ['opacity'],
});

const ready = async (canvasElement: HTMLElement) =>
  waitForAnimationsEnabled(await waitFor(() => getPaneLayout(canvasElement)));

export const GroupSwitchFades: Story = {
  args: {
    fixture: FIXTURE,
    start: 'grouped',
    transitions: [{ match: /pane-group switch %1/, to: 'grouped-shows-1' }],
  },
  play: async ({ canvasElement }) => {
    await ready(canvasElement);
    const tab = await drawn(`.pane-tab[data-pane-tab="%1"]`);
    await runStepCheck({
      act: () => userEvent.click(tab),
      pick: (a) =>
        a instanceof CSSAnimation &&
        a.animationName === 'group-switch-in' &&
        !!(a.effect as KeyframeEffect).target?.matches(paneSel('%1')),
      reference: (stand, tl) => move(tl, stand, { opacity: { from: 0, to: 1 } }, GROUP_SWITCH),
      props: ['opacity'],
    });
  },
};

export const ShiftDragJoin: Story = {
  args: {
    fixture: FIXTURE,
    start: 'two',
    transitions: [{ match: /pane-group join %1 %0 1/, to: 'grouped' }],
  },
  play: async ({ canvasElement }) => {
    await ready(canvasElement);
    const target = await drawn(paneSel('%0'));
    const from = centre(await drawn(`${paneSel('%1')} .pane-header`));
    const over = centre(target);
    await shiftPress(from);

    // Over the pane, anywhere on it: lit, and its header split in two equal
    // tabs, its own and the ghost of the one `%1` would become.
    moveTo(over);
    const ghost = await drawn(`${paneSel('%0')} [data-ghost-tab="%1"]`);
    await ghostSettled(ghost);
    await drawn('[data-join-cue="%0"]');
    const own = document.querySelector(`${paneSel('%0')} .pane-tab[data-pane-tab="%0"]`)!;
    const [g, o] = [ghost, own].map((el) => el.getBoundingClientRect());
    expect(Math.abs(g.width - o.width), 'the ghost tab is not half the header').toBeLessThanOrEqual(
      1,
    );
    expect(g.left, 'the ghost tab is not the header’s second half').toBeGreaterThanOrEqual(
      o.right - 1,
    );

    // Off it, back over its own pane: the ghost goes and the header is whole.
    moveTo({ x: from.x, y: from.y + 80 });
    await waitFor(() => {
      expect(document.querySelector('[data-ghost-tab]')).toBeNull();
      expect(document.querySelector(`${paneSel('%0')} .pane-tabs-group`)).toBeNull();
    });

    // Back over it, and released: `%1` folds into the tab and fades.
    moveTo(over);
    await drawn('[data-ghost-tab="%1"]');
    await runStepChecks(
      () => release(over),
      [
        widthOn('.pane-group-joining', GROUP_JOIN),
        fadeOn('.pane-group-joining', 1, 0, GROUP_JOIN_FADE),
      ],
    );
  },
};

export const ShiftDragLeave: Story = {
  args: {
    fixture: FIXTURE,
    start: 'grouped',
    transitions: [{ match: /pane-group leave %1 --beside %0 right/, to: 'left' }],
  },
  play: async ({ canvasElement }) => {
    await ready(canvasElement);
    const grouped = await drawn(paneSel('%0'));
    const box = grouped.getBoundingClientRect();
    const rightPart = { x: box.left + box.width * 0.8, y: box.top + box.height * 0.55 };
    await shiftPress(centre(await drawn(`.pane-tab[data-pane-tab="%1"]`)));

    // Over the right part: a ghost of `%1`'s pane, its header too, on the
    // right half; its own tab an empty, faint place.
    moveTo(rightPart);
    const ghost = await drawn('[data-leave-ghost="%1"]');
    await ghostSettled(ghost);
    await drawn('[data-leave-ghost="%1"] .pane-tab-title');
    const tab = document.querySelector<HTMLElement>('.pane-tab[data-pane-tab="%1"]')!;
    expect(tab.classList.contains('pane-tab-placeholder')).toBe(true);
    expect(Number(getComputedStyle(tab.querySelector('.pane-tab-title')!).opacity)).toBe(0);

    // Off every pane: the ghost goes and the tab is whole again.
    moveTo({ x: box.left + box.width / 2, y: box.bottom + 20 });
    await waitFor(() => {
      expect(document.querySelector('[data-leave-ghost]')).toBeNull();
      expect(tab.classList.contains('pane-tab-placeholder')).toBe(false);
    });

    // Back, and released: `%1` opens out of its tab into the ghost's box, fading in.
    moveTo(rightPart);
    const shown = (await drawn('[data-leave-ghost="%1"]')).getBoundingClientRect();
    await runStepChecks(
      () => release(rightPart),
      [
        widthOn('.pane-group-leaving', GROUP_LEAVE),
        fadeOn('.pane-group-leaving', 0, 1, GROUP_LEAVE_FADE),
      ],
    );
    await waitFor(() => {
      const landed = document.querySelector(paneSel('%1'))!;
      expect(landed.classList.contains('pane-entering')).toBe(false);
      const r = landed.getBoundingClientRect();
      for (const k of ['left', 'top', 'width', 'height'] as const) {
        expect(
          Math.abs(r[k] - shown[k]),
          `the pane lands off its ghost's ${k}`,
        ).toBeLessThanOrEqual(1);
      }
    });
  },
};
