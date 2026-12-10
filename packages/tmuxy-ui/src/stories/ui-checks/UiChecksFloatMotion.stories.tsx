/**
 * Motion checks for a float leaving and coming back: closed, it fades out
 * where it is; minimized, it shrinks into its pill, whose ring then lights
 * once; restored, it grows back out of the pill; a restore mid-minimize
 * turns it round from where it is drawn. Each runs through the user's path
 * (the header's buttons, the pill) and steps the app's own CSS animation
 * against the reference in `motionReference.ts`, the timing the `Every
 * motion` page's demos play (`stepCheck.ts`). The boxes a minimize and a
 * restore travel between are the page's, read here: the float's laid-out
 * box and its pill's.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { FixtureApp } from '../FixtureHarness';
import { asFixture, type Fixture } from '../fixtures/FixtureAdapter';
import floats from '../fixtures/gen/float-and-drawer.json';
import { storyApp } from '../storyApp';
import type { PaneId } from '../../domain/ids';
import { back, move } from './motionEntry';
import {
  FLOAT_FADE,
  FLOAT_MINIMIZE,
  FLOAT_RESTORE,
  FLOAT_RESTORE_FADE,
  PILL_CUE,
  floatClose,
  type Moves,
} from './motionReference';
import { runStepCheck } from './stepCheck';

const meta: Meta<typeof FixtureApp> = {
  title: 'UI checks/Float motion',
  component: FixtureApp,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'A float closing, minimizing into its pill and restored out of it, held to the `Every motion` page: each runs through its user path, and the app’s own CSS animation is paused and set to eleven points of its timing, each compared with the reference timeline seeked to the same time.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const FLOAT = '%1' as PaneId;
const FLOATS = asFixture(floats);
const floatState = FLOATS.states.float;

/** The recorded float, minimized: the state tmux answers `@tmuxy-float-minimized 1` with. */
const WITH_MINIMIZED: Fixture = {
  ...FLOATS,
  states: {
    ...FLOATS.states,
    'float-minimized': {
      ...floatState,
      windows: floatState.windows.map((w) => (w.id === '@1' ? { ...w, float_minimized: true } : w)),
    },
  },
};

const MINIMIZE_TRANSITIONS = [
  { match: /^set-option -w -t @1 @tmuxy-float-minimized 1$/, to: 'float-minimized' },
  { match: /^set-option -u -w -t @1 @tmuxy-float-minimized$/, to: 'float' },
];

const OPEN = { fixture: WITH_MINIMIZED, start: 'float', transitions: MINIMIZE_TRANSITIONS };
const PARKED = { ...OPEN, start: 'float-minimized' };

/** How long a wait on the app's state may take: a loaded machine draws late, never wrong. */
const PATIENT = { timeout: 10000 };

const named = (name: string) => (a: Animation) =>
  a instanceof CSSAnimation && a.animationName === name;

const floatBox = () => document.querySelector<HTMLElement>('.float-modal .modal-container');
const pill = () => document.querySelector<HTMLElement>(`[data-float-pill="${FLOAT}"]`);

/** Clicks what `selector` finds, once it is drawn. */
async function clickOn(selector: string) {
  const el = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(selector);
    expect(found, `${selector} is not drawn`).toBeTruthy();
    return found!;
  }, PATIENT);
  await userEvent.click(el);
}

const clickMinimize = () => clickOn('.float-container .pane-header-minimize');
const clickPill = () => clickOn(`[data-float-pill="${FLOAT}"] .float-queue-restore`);

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The float's box as laid out, with no transform of its own, in the
 * viewport's px, and how much the page is drawn scaled (the story fits the
 * app to its canvas): the float's own px are the viewport's over `scale`.
 */
function laidOut(el: HTMLElement): Box & { scale: number } {
  const parent = el.offsetParent as HTMLElement;
  const r = parent.getBoundingClientRect();
  const scale = r.width / parent.offsetWidth;
  return {
    left: r.left + el.offsetLeft * scale,
    top: r.top + el.offsetTop * scale,
    width: el.offsetWidth * scale,
    height: el.offsetHeight * scale,
    scale,
  };
}

/** The move that draws the float on `to`: centre to centre, scaled to its box, each axis on its own. */
function onto(to: Box): Moves {
  const f = laidOut(floatBox()!);
  const centre = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
  const [a, b] = [centre(f), centre(to)];
  return {
    translateX: { from: 0, to: (b.x - a.x) / f.scale },
    translateY: { from: 0, to: (b.y - a.y) / f.scale },
    scaleX: { from: 1, to: to.width / f.width },
    scaleY: { from: 1, to: to.height / f.height },
  };
}

/** The float is gone from the page, not just faded out. */
const floatGone = () =>
  waitFor(() => expect(document.querySelectorAll('.modal-overlay')).toHaveLength(0), PATIENT);

/** Its pill is drawn where a person sees it. */
const pillShown = () =>
  waitFor(() => {
    expect(pill(), 'the float has no pill').toBeTruthy();
    expect(getComputedStyle(pill()!).visibility).toBe('visible');
  }, PATIENT);

export const CloseFloat: Story = {
  args: {
    fixture: FLOATS,
    start: 'float',
    transitions: [{ match: /^kill-pane -t %1$/, to: 'float-closed' }],
  },
  play: async () => {
    await runStepCheck({
      act: () => clickOn('.float-container .pane-header-close'),
      pick: named('float-leave'),
      reference: (stand, tl) => floatClose(tl, stand),
      props: ['opacity', 'transform'],
    });
    await floatGone();
  },
};

export const MinimizeFloat: Story = {
  args: OPEN,
  play: async () => {
    await runStepCheck({
      act: clickMinimize,
      pick: named('float-minimize'),
      // Its pill is drawn, out of sight, from the click: the box it lands on.
      reference: (stand, tl) =>
        move(
          tl,
          stand,
          { ...onto(pill()!.getBoundingClientRect()), opacity: { from: 1, to: 0 } },
          FLOAT_MINIMIZE,
        ),
      props: ['opacity', 'transform'],
    });
    await floatGone();
    await pillShown();
    // Landed, the pill's ring lights and fades out once.
    await runStepCheck({
      act: () => {},
      pick: named('pill-cue'),
      reference: (stand, tl) => move(tl, stand, { opacity: { from: 1, to: 0 } }, PILL_CUE),
      props: ['opacity'],
    });
  },
};

export const RestoreFloat: Story = {
  args: PARKED,
  play: async () => {
    await pillShown();
    let from: Box = { left: 0, top: 0, width: 0, height: 0 };
    await runStepCheck({
      act: async () => {
        // Where the click finds it: a page too small for the app scrolls to it first.
        pill()!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        from = pill()!.getBoundingClientRect();
        await clickPill();
      },
      pick: named('float-restore'),
      reference: (stand, tl) => move(tl, stand, back(onto(from)), FLOAT_RESTORE),
      props: ['transform'],
    });
    // Fading in over the first half of its way back, on its own clock.
    await runStepCheck({
      act: () => {},
      pick: named('float-restore-fade'),
      reference: (stand, tl) =>
        move(tl, stand, { opacity: { from: 0, to: 1 } }, FLOAT_RESTORE_FADE),
      props: ['opacity'],
    });
    expect(pill(), 'the pill goes as the float comes back').toBeNull();
  },
};

/**
 * Restore mid-minimize (another client clears the tag): the float turns
 * back from the box and the opacity it is drawn at, with no jump, and ends
 * on screen where it was.
 */
export const InterruptedMinimizeFloat: Story = {
  args: OPEN,
  play: async () => {
    const box = await waitFor(() => {
      expect(floatBox()).toBeTruthy();
      return floatBox()!;
    }, PATIENT);
    const place = laidOut(box);
    // Held the moment it starts, before a frame: a slow machine would land it first.
    let leaving: Animation | undefined;
    const hold = new MutationObserver(() => {
      leaving ??= box.getAnimations().find(named('float-minimize'));
      leaving?.pause();
    });
    hold.observe(box, { attributes: true, attributeFilter: ['data-float-motion'] });
    try {
      await clickMinimize();
      await waitFor(
        () => expect(leaving, 'the float did not start to minimize').toBeTruthy(),
        PATIENT,
      );
    } finally {
      hold.disconnect();
    }
    leaving = leaving!;
    leaving.currentTime = FLOAT_MINIMIZE.duration / 2;
    const drawn = box.getBoundingClientRect();
    const opacity = parseFloat(getComputedStyle(box).opacity);
    storyApp().send({ type: 'MINIMIZE_FLOAT', paneId: FLOAT, minimized: false });
    const turned = await waitFor(() => {
      const found = box
        .getAnimations()
        .filter((a) => a instanceof CSSAnimation && /^float-restore/.test(a.animationName));
      expect(found, 'the float did not turn back').toHaveLength(2);
      return found;
    }, PATIENT);
    turned.forEach((a) => {
      a.pause();
      a.currentTime = 0;
    });
    const start = box.getBoundingClientRect();
    const off = (['left', 'top', 'width', 'height'] as const).filter(
      (k) => Math.abs(start[k] - drawn[k]) > 1,
    );
    expect(
      off,
      `it jumped: drawn at ${JSON.stringify(drawn)}, turned at ${JSON.stringify(start)}`,
    ).toEqual([]);
    expect(Math.abs(parseFloat(getComputedStyle(box).opacity) - opacity)).toBeLessThanOrEqual(0.02);
    expect(drawn.width, 'it had started to shrink').toBeLessThan(place.width - 1);
    turned.forEach((a) => a.finish());
    const end = box.getBoundingClientRect();
    expect(Math.abs(end.left - place.left) + Math.abs(end.width - place.width)).toBeLessThanOrEqual(
      1,
    );
    expect(box.closest('.modal-overlay')?.hasAttribute('inert')).toBe(false);
  },
};

export const ReducedMotionMinimizeFloat: Story = {
  tags: ['reduced-motion'],
  args: OPEN,
  play: async () => {
    await runStepCheck({
      act: clickMinimize,
      pick: named('float-fade-out'),
      // A fade in place: the transform stays none.
      reference: (stand, tl) => move(tl, stand, { opacity: { from: 1, to: 0 } }, FLOAT_FADE),
      props: ['opacity', 'transform'],
    });
    await floatGone();
    await pillShown();
    expect(document.querySelector('.float-queue-cue'), 'no ring').toSatisfy(
      (cue: Element | null) => !cue || getComputedStyle(cue).display === 'none',
    );
  },
};

export const ReducedMotionRestoreFloat: Story = {
  tags: ['reduced-motion'],
  args: PARKED,
  play: async () => {
    await pillShown();
    await runStepCheck({
      act: clickPill,
      pick: named('float-fade-in'),
      reference: (stand, tl) => move(tl, stand, { opacity: { from: 0, to: 1 } }, FLOAT_FADE),
      props: ['opacity', 'transform'],
    });
  },
};
