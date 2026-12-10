/**
 * A motion check that steps the app's own animation instead of sampling
 * frames (TESTS-STORYBOOK.md, "Step animations, don't sample them"): the
 * motion is run through the app's user path, its CSS animation or transition
 * is caught the moment it starts, paused, and set to eleven points of its
 * timing; at each the moving element's computed style is compared with the
 * reference timeline seeked to the same time over a stand-in of the same
 * size. Nothing depends on how many frames a loaded machine paints, so it
 * holds the duration, the easing, the from and the to exactly.
 */

import type { Timeline } from 'animejs';
import { expect, waitFor } from 'storybook/test';
import { referenceTimeline } from './motionReference';

/** The computed properties a stepped check reads, on both sides. */
export type StepProp = 'opacity' | 'transform' | 'left' | 'top' | 'width' | 'height';

/** One animation a motion runs, and the reference it is held to. */
export interface StepPick {
  /** The app's animation: by its target and its name or property. */
  pick: (a: Animation) => boolean;
  /**
   * Writes the reference into `tl` over `stand`, a stand-in of the moving
   * element's size; `from` and `to` are the app's own keyframes, for a motion
   * whose ends depend on the page (a glide between two tabs).
   */
  reference: (stand: HTMLElement, tl: Timeline, keyframes: ComputedKeyframe[]) => void;
  props: StepProp[];
  /**
   * For a motion no stand-in can draw the same (a colour, a wash): how far
   * along the app's element is at each point, 0 to 1, held to the stand-in's
   * opacity, which the reference moves from 0 to 1 on the motion's timing.
   */
  level?: (el: HTMLElement, anim: Animation) => number;
  /**
   * For an animation whose element the app removes on a timer of its own
   * (the copy flash closes copy mode when its clock ends, however long the
   * stepping takes): its keyframes and timing, copied the moment it starts
   * onto a twin that stays, are stepped instead.
   */
  twin?: boolean;
}

/** The caught animation's keyframes and timing on a hidden twin of its element, paused. */
function onTwin(anim: Animation): Animation {
  const effect = anim.effect as KeyframeEffect;
  const twin = document.createElement('div');
  Object.assign(twin.style, { position: 'fixed', visibility: 'hidden', pointerEvents: 'none' });
  document.body.append(twin);
  const copy = new Animation(
    new KeyframeEffect(twin, effect.getKeyframes(), effect.getTiming()),
    document.timeline,
  );
  copy.pause();
  // The app's own goes on as if nothing had looked at it.
  anim.play();
  return copy;
}

export interface StepCheck extends StepPick {
  act: () => void | Promise<void>;
}

const POINTS = 10;

/** `matrix(...)`, `none` or a length as numbers; a `none` transform is the identity. */
function numbers(prop: StepProp, value: string): number[] {
  if (prop === 'transform') {
    if (value === 'none') return [1, 0, 0, 1, 0, 0];
    return (value.match(/-?[\d.e-]+/g) ?? []).map(Number);
  }
  return [parseFloat(value)];
}

/** How far two readings may differ: a 1px box, 0.01 of a scale, 0.02 of opacity. */
function within(prop: StepProp, i: number, a: number, b: number): boolean {
  if (prop === 'opacity') return Math.abs(a - b) <= 0.02;
  if (prop === 'transform' && i < 4) return Math.abs(a - b) <= 0.01;
  return Math.abs(a - b) <= 1;
}

const read = (el: HTMLElement, props: StepProp[]) => {
  const s = getComputedStyle(el);
  return props.map((p) => [p, s[p]] as const);
};

/** Catches the first animation `pick` takes, on the DOM change that starts it or the frame after. */
function catchAnimation(pick: (a: Animation) => boolean) {
  let caught: Animation | null = null;
  const look = () => {
    if (caught) return;
    caught = document.getAnimations().find(pick) ?? null;
    caught?.pause();
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  let live = true;
  const frame = () => {
    if (!live) return;
    look();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    get: () => caught,
    stop: () => {
      live = false;
      observer.disconnect();
    },
  };
}

const label = (a: Animation) =>
  a instanceof CSSTransition
    ? `the ${a.transitionProperty} transition`
    : `animation ${(a as CSSAnimation).animationName}`;

/** Runs `check`, and fails naming what the app does off the reference. */
export const runStepCheck = ({ act, ...pick }: StepCheck) => runStepChecks(act, [pick]);

/**
 * Runs `act` once and holds each animation it starts that a pick takes (two
 * transitions of one move, a box and a fade): every one is caught as it
 * starts and stepped in turn. Fails naming, for each, its length and each
 * stepped point where a property is off.
 */
export async function runStepChecks(
  act: () => void | Promise<void>,
  picks: StepPick[],
): Promise<void> {
  const watches = picks.map((p) => catchAnimation(p.pick));
  let anims: Animation[];
  try {
    await act();
    anims = await waitFor(
      () =>
        watches.map((w) => {
          const a = w.get();
          expect(a, 'the app ran no animation for the motion').toBeTruthy();
          return a!;
        }),
      { timeout: 8000 },
    );
  } finally {
    for (const w of watches) w.stop();
  }
  // A twin is taken at once, before the app's own element can go.
  const held = anims.map((a, i) => (picks[i].twin ? onTwin(a) : a));
  const problems = picks.flatMap((p, i) => step(held[i], p));
  expect(problems, `the app does not move as the reference does:\n${problems.join('\n')}`).toEqual(
    [],
  );
}

/** Steps `anim` through eleven points against `check`'s reference; what is off, as lines. */
function step(anim: Animation, check: StepPick): string[] {
  const effect = anim.effect as KeyframeEffect;
  const el = effect.target as HTMLElement;
  const lasts = Number(effect.getComputedTiming().duration);

  const stand = document.createElement('div');
  Object.assign(stand.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: `${el.offsetWidth}px`,
    height: `${el.offsetHeight}px`,
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  document.body.append(stand);
  const tl = referenceTimeline();
  check.reference(stand, tl, effect.getKeyframes());
  const problems: string[] = [];
  try {
    if (Math.abs(lasts - tl.duration) > 1) {
      problems.push(`${label(anim)} lasts ${lasts}ms, the reference ${tl.duration}ms`);
    }
    for (let k = 0; k <= POINTS; k++) {
      const t = (k / POINTS) * tl.duration;
      anim.currentTime = Math.min(t, lasts);
      tl.seek(t);
      if (check.level) {
        const a = check.level(el, anim);
        const b = parseFloat(getComputedStyle(stand).opacity);
        if (!within('opacity', 0, a, b)) {
          problems.push(`level at ${t.toFixed(0)}ms: app ${a.toFixed(3)}, reference ${b}`);
        }
      }
      const app = read(el, check.props);
      const ref = read(stand, check.props);
      app.forEach(([prop, value], i) => {
        const a = numbers(prop, value);
        const b = numbers(prop, ref[i][1]);
        if (a.length !== b.length || a.some((v, j) => !within(prop, j, v, b[j]))) {
          problems.push(
            `${label(anim)}: ${prop} at ${t.toFixed(0)}ms: app ${value}, reference ${ref[i][1]}`,
          );
        }
      });
    }
  } finally {
    stand.remove();
    if (check.twin) el.remove();
    // A looping animation has no end to finish at: it goes on from where it stood.
    if (Number.isFinite(Number(effect.getComputedTiming().endTime))) anim.finish();
    else anim.play();
  }
  return problems;
}

/**
 * Under reduced motion the motion does not run: once `landed` says the
 * motion's end is on screen, and a frame has been painted there, no
 * animation `pick` takes has started, of any length.
 */
export async function runNoMotionCheck(check: {
  act: () => void | Promise<void>;
  pick: (a: Animation) => boolean;
  landed: () => boolean;
}): Promise<void> {
  expect(
    matchMedia('(prefers-reduced-motion: reduce)').matches,
    'this check needs reduced motion on: the probe turns it on for the `reduced-motion` tag',
  ).toBe(true);
  const watch = catchAnimation(check.pick);
  try {
    await check.act();
    await waitFor(() => expect(check.landed(), 'the motion never reached its end').toBe(true), {
      timeout: 8000,
    });
    await new Promise((r) => requestAnimationFrame(r));
  } finally {
    watch.stop();
  }
  const ran = watch.get();
  expect(ran, ran ? `${label(ran)} runs under reduced motion` : '').toBeNull();
}
