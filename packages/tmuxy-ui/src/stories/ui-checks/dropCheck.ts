/**
 * A pane dragged by its header onto another and let go, by the mouse events
 * a person's drag makes. Resting on the other pane swaps the two: that one
 * glides into the dragged pane's slot. Let go, the dragged pane glides from
 * where it was dropped to its new slot, never back to a slot first. Each
 * glide is held frame by frame to one glide on the resize clock between its
 * ends, as a motion check reads its reference. Every wait is on a state: the
 * drag started, the panes swapped, the glides ended.
 */

import { expect, waitFor } from 'storybook/test';
import { getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';
import { relativeBox } from './drawnCompare';
import {
  TOLERANCE,
  nonMonotonic,
  readFrame,
  recordMotion,
  type Frame,
  type Sample,
} from './motionCompare';
import { paneLocator } from './motionCheck';
import type { Timing } from './motionReference';
import { uiCheckRoots } from './uiCheckSteps';

export interface DropCheck {
  /** The pane dragged by its header. */
  dragged: string;
  /** The pane it is dropped on. */
  onto: string;
  /** The clock both glides run on. */
  timing: Timing;
}

const mouse = (el: Element, type: string, at: { x: number; y: number }) =>
  el.dispatchEvent(
    new MouseEvent(type, { button: 0, clientX: at.x, clientY: at.y, bubbles: true }),
  );

const BOX = ['left', 'top', 'width', 'height'] as const;
const fmt = (v: number) => (Math.round(v * 10) / 10).toString();

/** When a CSS transition of the box began on `el` for `ms`, on the document timeline. */
const glideStart = (animations: Iterable<Animation>, el: Element, ms: number) =>
  [...animations].find(
    (a) =>
      a instanceof CSSTransition &&
      ['left', 'top'].includes(a.transitionProperty) &&
      (a.effect as KeyframeEffect | null)?.target === el &&
      Number(a.effect?.getComputedTiming().duration) === ms,
  )?.startTime ?? null;

/**
 * Samples of `id` off one glide from `from` to `to` on `timing`, begun at
 * `t0`: each box read at its sample's time, give or take a frame, as the
 * motion checks read a reference (`motionCompare.ts`).
 */
function glideOff(
  samples: Sample[],
  id: string,
  [from, to]: [Frame, Frame],
  timing: Timing,
  t0: number,
): string[] {
  const at = (ms: number, k: (typeof BOX)[number]) =>
    from[k] + (to[k] - from[k]) * timing.ease(Math.min(1, Math.max(0, ms / timing.duration)));
  return samples.flatMap((s) => {
    const f = s.frames.get(id);
    if (!f) return [];
    const t = s.time - t0;
    return BOX.flatMap((k) => {
      const refs = [t - TOLERANCE.skewMs, t, t + TOLERANCE.skewMs].map((ms) => at(ms, k));
      const [lo, hi] = [Math.min(...refs) - TOLERANCE.px, Math.max(...refs) + TOLERANCE.px];
      return f[k] < lo || f[k] > hi
        ? [`${id} ${k} at ${fmt(t)}ms: ${fmt(f[k])}, the glide ${fmt(lo)}…${fmt(hi)}`]
        : [];
    });
  });
}

/** One glide held to its reference, or why it could not be. */
function heldGlide(
  rec: { samples: Sample[]; animations: Set<Animation> },
  samples: Sample[],
  el: HTMLElement,
  id: string,
  ends: [Frame, Frame],
  timing: Timing,
) {
  const t0 = glideStart(rec.animations, el, timing.duration);
  if (t0 === null) return [`${id} ran no ${timing.duration}ms glide`];
  return [...glideOff(samples, id, ends, timing, Number(t0)), ...nonMonotonic(samples, [id])];
}

const near = (a: Frame, b: Frame) =>
  (['left', 'top', 'width', 'height'] as const).every((k) => Math.abs(a[k] - b[k]) <= TOLERANCE.px);

/** No transition left running on `el`. */
const still = (el: Element) => el.getAnimations().every((a) => a.playState !== 'running');

export async function runDropCheck(canvasElement: HTMLElement, check: DropCheck) {
  const roots = await uiCheckRoots(canvasElement);
  const layout = getPaneLayout(roots.app);
  await waitForAnimationsEnabled(layout);
  const locate = paneLocator([]);
  const pane = (id: string) => locate(roots.app, id)!;
  const [dragged, onto] = [pane(check.dragged), pane(check.onto)];
  const [draggedSlot, ontoSlot] = [readFrame(dragged, roots.app), readFrame(onto, roots.app)];

  // The drag reads the pointer against the layout's client box in the
  // layout's own px, so the target point is the pane's middle in those.
  const head = dragged.querySelector('.pane-header')!.getBoundingClientRect();
  const start = { x: head.left + head.width / 2, y: head.top + head.height / 2 };
  const box = layout.getBoundingClientRect();
  const t = relativeBox(onto, layout);
  const over = { x: box.left + t.left + t.width / 2, y: box.top + t.top + t.height / 2 };

  const rec = recordMotion(roots, [check.dragged, check.onto], locate);
  let drop: Sample;
  try {
    mouse(dragged.querySelector('.pane-header')!, 'mousedown', start);
    mouse(dragged, 'mousemove', { x: start.x + 16, y: start.y + 4 });
    await waitFor(() => expect(layout).toHaveClass('pane-layout-dragging'));
    mouse(onto, 'mousemove', over);
    await waitFor(
      () => {
        expect(near(readFrame(onto, roots.app), draggedSlot), 'the panes did not swap').toBe(true);
        expect(still(onto)).toBe(true);
      },
      { timeout: 8000 },
    );
    drop = {
      time: Number(document.timeline.currentTime),
      frames: new Map([[check.dragged, readFrame(dragged, roots.app)]]),
    };
    mouse(onto, 'mouseup', over);
    await waitFor(
      () => {
        expect(layout).not.toHaveClass('pane-layout-dragging');
        expect(near(readFrame(dragged, roots.app), ontoSlot), 'the dropped pane did not land').toBe(
          true,
        );
        expect(still(dragged)).toBe(true);
      },
      { timeout: 8000 },
    );
  } finally {
    rec.stop();
  }
  const landing = [drop, ...rec.samples.filter((s) => s.time > drop.time)];
  const dropped = drop.frames.get(check.dragged)!;
  const off = [
    ...heldGlide(rec, rec.samples, onto, check.onto, [ontoSlot, draggedSlot], check.timing),
    ...heldGlide(rec, landing, dragged, check.dragged, [dropped, ontoSlot], check.timing),
  ];
  expect(off, off.slice(0, 16).join('\n')).toEqual([]);
}
