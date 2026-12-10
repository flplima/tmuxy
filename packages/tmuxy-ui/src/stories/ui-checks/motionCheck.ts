/**
 * One motion check, start to end: the mock's reference timeline built from
 * its from- and to-boxes, the app's elements sampled while the same action
 * runs through the app's user path, the mock played beside it for the eye,
 * then every sample compared with the timeline seeked to its time. Where
 * the mocks are ahead of the app (`motionSpecs.ts`), the mock's loop
 * afterwards plays the proposal (`eye`); the check stays on the reference.
 */

import type { Timeline } from 'animejs';
import { expect, waitFor } from 'storybook/test';
import { APPEARANCE, getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';
import { storyApp } from '../storyApp';
import { relativeBox, type Roots } from './drawnCompare';
import {
  TOLERANCE,
  compareMotion,
  motionSpan,
  nonMonotonic,
  ofTheMotion,
  readFrame,
  recordMotion,
  type Frame,
  type Locate,
  type Sample,
} from './motionCompare';
import { uiCheckRoots } from './uiCheckSteps';
import { referenceTimeline, type Timing } from './motionReference';
import { cycleTimeline, type CycleStep, type LoopPlayer } from './motionLoop';
import { checkCycle, checkPlayback } from './loopCheck';
import type { MockSides, PaneReference } from './paneReferences';

export interface MotionCheck {
  /** What the motion is called, as the mock's loop names its step. */
  label: string;
  /** The elements the motion moves, by the key `locate` finds them by in either root. */
  ids: string[];
  locate: Locate;
  /** Writes the motion into `tl`: a seek-only one for the check, the mock's cycle for the eye. */
  reference: PaneReference;
  /**
   * The motion that brings the mock back where it began, over the same mock:
   * the loop plays the motion, then this, so a pass ends where the next begins.
   * Never compared with the app: the app makes its move once.
   */
  back?: EyeStep;
  /**
   * What the mock's loop plays once the check is over, where the mocks are
   * ahead of the app: the proposed motion, then its way back. Never compared
   * with the app; `reference` stays what the app is held to.
   */
  eye?: EyeStep[];
  act: () => void | Promise<void>;
}

/** One step of the mock's loop: its name, its timing, and what it writes into the timeline. */
export interface EyeStep {
  label: string;
  timing: Timing;
  reference: PaneReference;
}

/** A pane by its tmux id; `new` is the one pane the before-state did not have. */
export function paneLocator(existing: string[]): Locate {
  return (root, id) => {
    const panes = [...root.querySelectorAll<HTMLElement>('[data-pane-id]')].filter((el) =>
      el.matches('.pane-layout-item, .uim-pane'),
    );
    if (id !== 'new') return panes.find((el) => el.dataset.paneId === id) ?? null;
    return panes.find((el) => !existing.includes(el.dataset.paneId ?? '')) ?? null;
  };
}

/** Where an element sits in its positioned parent, as the mock places it. */
const inParent = (el: HTMLElement): Frame => ({
  ...relativeBox(el, el.offsetParent ?? el),
  opacity: parseFloat(getComputedStyle(el).opacity),
});

async function mockSides(canvasElement: HTMLElement, roots: Roots, check: MotionCheck) {
  let before: HTMLElement | null = null;
  await waitFor(() => {
    before = canvasElement.querySelector<HTMLElement>('[data-ui-mock-before] [data-ui-mock]');
    expect(before, 'the mock of the before-state did not draw').toBeTruthy();
  });
  const el = (id: string) => {
    const found = check.locate(roots.mock, id);
    if (!found) throw new Error(`the mock draws no ${id}`);
    return found;
  };
  const after = new Map(check.ids.map((id) => [id, inParent(el(id))]));
  const sides: MockSides = {
    el,
    before: (id) => {
      const found = check.locate(before!, id);
      return found ? inParent(found) : null;
    },
    after: (id) => after.get(id)!,
  };
  return sides;
}

const listed = (title: string, lines: string[]) =>
  lines.length === 0
    ? []
    : [`${title} (${lines.length}):`, ...lines.slice(0, 12), ...(lines.length > 12 ? ['…'] : [])];

/**
 * What the samples say against the reference: empty when the app moves as
 * the mock does. A page too busy to paint inside the motion leaves only its
 * ends, its length and its direction to check; every frame it does paint is
 * held to the reference exactly.
 */
function judge(
  tl: Timeline,
  rec: ReturnType<typeof recordMotion>,
  roots: Roots,
  check: MotionCheck,
) {
  const span = motionSpan(rec.animations)!;
  const t0 = span.start;
  const lasted = span.end - span.start;
  return [
    ...(Math.abs(lasted - tl.duration) > TOLERANCE.skewMs
      ? [`the app's motion lasts ${lasted.toFixed(0)}ms, the reference ${tl.duration}ms`]
      : []),
    ...listed(
      'off the reference',
      compareMotion(tl, rec.samples, t0, roots, check.ids, check.locate),
    ),
    ...listed('not monotonic', nonMonotonic(rec.samples, check.ids)),
  ];
}

/** What the mock draws of the motion's elements, to a tenth of a px: boxes and opacity. */
const lookOf = (check: MotionCheck, mock: MockSides) => () =>
  check.ids
    .map((id) => {
      const f = inParent(mock.el(id));
      const t = getComputedStyle(mock.el(id)).transform;
      return [f.left, f.top, f.width, f.height, f.opacity].map((v) => v.toFixed(1)).join(',') + t;
    })
    .join('|');

const settledAfter = (samples: Sample[], end: number) =>
  (samples[samples.length - 1]?.time ?? 0) > end + 2 * TOLERANCE.skewMs;

/** The mock's cycle: the proposal where it has one, else the motion, then its way back when it has one. */
function cycleOf(check: MotionCheck, mock: MockSides, motionMs: number): CycleStep[] {
  const played = (step: EyeStep): CycleStep => ({
    label: step.label,
    ms: step.timing.duration,
    play: (tl, at) => step.reference(mock, tl, at),
  });
  if (check.eye) return check.eye.map(played);
  return [
    { label: check.label, ms: motionMs, play: (tl, at) => check.reference(mock, tl, at) },
    ...(check.back ? [played(check.back)] : []),
  ];
}

/** Where the loop's first motion starts and lands, as a timeline of that motion alone draws it. */
function endsOf(step: EyeStep, mock: MockSides, look: () => string) {
  const tl = referenceTimeline();
  step.reference(mock, tl);
  tl.seek(0);
  const from = look();
  tl.seek(tl.duration);
  return { look, from, to: look() };
}

/**
 * The check, then the loop: once every sample is judged, the mock replays
 * the motion, and its way back, on a timeline of its own in `loop`, held to
 * its cycle (`checkCycle`: it ends as it began, its holds and steps where
 * they belong, read by seeking) and to what the toolbar's Pause and Speed say
 * (`loopCheck.ts`). The check's timeline is never played again, has no start
 * hold, and the loop starts only after the comparison has read everything it compares.
 * Where the check has an `eye`, the loop plays it instead, held to the same
 * cycle, its first step to where a timeline of that step alone starts and lands.
 */
export async function runMotionCheck(
  canvasElement: HTMLElement,
  check: MotionCheck,
  loop: LoopPlayer,
) {
  const roots = await uiCheckRoots(canvasElement);
  await waitForAnimationsEnabled(getPaneLayout(roots.app));
  const mock = await mockSides(canvasElement, roots, check);
  const tl = referenceTimeline();
  check.reference(mock, tl);
  const look = lookOf(check, mock);
  tl.seek(0);
  const from = look();

  const rec = recordMotion(roots, check.ids, check.locate);
  try {
    await check.act();
    tl.play();
    await waitFor(
      () => {
        const span = motionSpan(rec.animations);
        expect(span, 'the app ran no transition for the motion').not.toBeNull();
        expect(roots.app.querySelector('.pane-entering, .pane-shifting')).toBeNull();
        expect(settledAfter(rec.samples, span!.end)).toBe(true);
        expect(tl.completed).toBe(true);
      },
      { timeout: 8000 },
    );
  } finally {
    rec.stop();
  }
  const problems = judge(tl, rec, roots, check);
  tl.seek(tl.duration);
  const to = look();
  const ends = check.eye ? endsOf(check.eye[0], mock, look) : { look, from, to };
  const steps = cycleOf(check, mock, tl.duration);
  loop.attach(cycleTimeline(steps), roots.mock, steps[0].label);
  if (problems.length > 0) {
    throw new Error(`the app does not move as the mock does:\n${problems.join('\n')}`);
  }
  const off = checkCycle(loop, ends, steps.length > 1);
  expect(off, off.join('\n')).toEqual([]);
  await checkPlayback([loop], [mock.el(check.ids[0])]);
}

/** Why the app must not move: the page asks for reduced motion, or tmuxy.conf turns animations off. */
export type Stillness = 'reduced-motion' | 'animations-off';

/** `@tmuxy-animations off` reaching the client, as tmuxy.conf's appearance does. */
export async function turnAnimationsOff(layout: HTMLElement) {
  storyApp().send({
    type: 'THEME_SETTINGS_RECEIVED',
    theme: 'default',
    mode: 'dark',
    appearance: { ...APPEARANCE, animations: false },
  });
  await waitFor(() => expect(layout).toHaveClass('pane-layout-no-animations'));
}

/**
 * Under `prefers-reduced-motion`, or with animations off, nothing travels:
 * every frame the app paints shows each element where it started or where
 * it ends, never between. The elements `fades` names may fade in place (a
 * change of opacity, which reduced motion keeps): their box still never
 * leaves its ends, and nothing but their opacity transitions.
 */
export async function runStillCheck(
  canvasElement: HTMLElement,
  check: MotionCheck,
  why: Stillness = 'reduced-motion',
  fades: string[] = [],
) {
  if (why === 'reduced-motion') {
    expect(
      matchMedia('(prefers-reduced-motion: reduce)').matches,
      'this check needs reduced motion on: the probe turns it on for the `reduced-motion` tag',
    ).toBe(true);
  }
  const roots = await uiCheckRoots(canvasElement);
  await waitForAnimationsEnabled(getPaneLayout(roots.app));
  if (why === 'animations-off') await turnAnimationsOff(getPaneLayout(roots.app));
  const mock = await mockSides(canvasElement, roots, check);
  // The mock's frames in root coordinates, as the app's are read.
  const shift = relativeBox(mock.el(check.ids[0]).offsetParent!, roots.mock);
  const inRoot = (f: Frame): Frame => ({ ...f, left: f.left + shift.left, top: f.top + shift.top });
  const ends = new Map(
    check.ids.map((id) => [id, [mock.before(id), mock.after(id)].filter((f) => !!f).map(inRoot)]),
  );

  const fading = (id: string, f: Frame) => (fades.includes(id) ? { ...f, opacity: NaN } : f);
  const rec = recordMotion(roots, check.ids, check.locate);
  try {
    await check.act();
    await waitFor(
      () => {
        for (const id of check.ids) {
          const el = check.locate(roots.app, id);
          expect(el, `the app draws no ${id}`).toBeTruthy();
          const drawn = readFrame(el!, roots.app);
          expect(near(fading(id, drawn), fading(id, inRoot(mock.after(id))))).toBe(true);
        }
        expect(rec.samples.length).toBeGreaterThan(2);
      },
      { timeout: 8000 },
    );
  } finally {
    rec.stop();
  }
  const between = rec.samples.flatMap((s) =>
    [...s.frames]
      .filter(([id, f]) => !ends.get(id)!.some((end) => near(fading(id, f), fading(id, end))))
      .map(([id, f]) => `${id} drawn between its ends: ${JSON.stringify(f)}`),
  );
  // A frame a busy page never painted would hide a glide: a transition of
  // any length on what moves is travel, painted or not.
  const fadeTargets = fades.map((id) => check.locate(roots.app, id));
  const fadesInPlace = (a: Animation) =>
    a instanceof CSSTransition &&
    a.transitionProperty === 'opacity' &&
    fadeTargets.includes((a.effect as KeyframeEffect).target as HTMLElement);
  const glides = [...rec.animations]
    .filter((a) => ofTheMotion(a) && !fadesInPlace(a))
    .filter((a) => Number(a.effect?.getComputedTiming().duration) > 0)
    .map((a) => `${describe(a)} runs ${Number(a.effect!.getComputedTiming().duration)}ms`);
  const problems = [...between.slice(0, 8), ...glides];
  expect(problems, problems.join('\n')).toEqual([]);
}

const describe = (a: Animation) =>
  a instanceof CSSTransition ? `a ${a.transitionProperty} transition` : `animation ${a.id}`;

/** Two frames alike; an opacity of NaN on both is left out (a fade in place). */
const near = (a: Frame, b: Frame) =>
  (['left', 'top', 'width', 'height'] as const).every(
    (k) => Math.abs(a[k] - b[k]) <= TOLERANCE.px,
  ) &&
  ((Number.isNaN(a.opacity) && Number.isNaN(b.opacity)) ||
    Math.abs(a.opacity - b.opacity) <= TOLERANCE.opacity);
