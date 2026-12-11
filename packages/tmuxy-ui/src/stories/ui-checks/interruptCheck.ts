/**
 * A motion interrupted: a second action lands while the first one's panes
 * are still moving. Nothing may snap. Each pane stays inside the band
 * between where it was first drawn and where it ends, and no frame moves a
 * pane further than its clock could carry it since the frame before: a
 * retarget that restarted from the box the pane was heading for, or a new
 * pane opening from an edge that is not drawn, shows up as such a frame.
 * The second action waits on a state (a frame of the motion past the time),
 * never on a sleep.
 */

import { expect, waitFor } from 'storybook/test';
import { getPaneLayout, waitForAnimationsEnabled } from '../animationStoryHelpers';
import {
  TOLERANCE,
  motionSpan,
  nonMonotonic,
  recordMotion,
  type Locate,
  type Sample,
} from './motionCompare';
import type { Timing } from './motionReference';
import { uiCheckRoots } from './uiCheckSteps';

export interface InterruptCheck {
  /** Every pane the two motions move, by the key `locate` finds them by. */
  ids: string[];
  locate: Locate;
  /** The first action. */
  act: () => void | Promise<void>;
  /** How far into the first motion the second action goes, in ms. */
  at: number;
  /** The second action. */
  then: () => void | Promise<void>;
  /** The clock both motions run on. */
  timing: Timing;
}

const BOX = ['left', 'top', 'width', 'height'] as const;

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();

/** Each pane's track: its frames, with the time each was drawn. */
function tracks(samples: Sample[], ids: string[]) {
  return ids.map((id) => ({
    id,
    track: samples.flatMap((s) => {
      const f = s.frames.get(id);
      return f ? [{ time: s.time, f }] : [];
    }),
  }));
}

/** Frames outside the band between where a pane was first drawn and where it ends. */
function bandOff(samples: Sample[], ids: string[]): string[] {
  return tracks(samples, ids).flatMap(({ id, track }) => {
    if (track.length === 0) return [`${id} was never drawn`];
    const [start, end] = [track[0].f, track[track.length - 1].f];
    return track.flatMap(({ time, f }) =>
      BOX.filter(
        (k) =>
          f[k] < Math.min(start[k], end[k]) - TOLERANCE.px ||
          f[k] > Math.max(start[k], end[k]) + TOLERANCE.px,
      ).map(
        (k) => `${id} ${k} at ${fmt(time)}: ${fmt(f[k])}, outside ${fmt(start[k])}…${fmt(end[k])}`,
      ),
    );
  });
}

/**
 * Frames that moved a pane further than its clock could since the frame
 * before: the share of its whole travel the curve covers in that time, and
 * a frame's skew. A pane new to the motion is held the same way from
 * nothing: its first frame is within that of no width or no height.
 */
function jumpsOff(samples: Sample[], ids: string[], timing: Timing): string[] {
  const reach = (ms: number) => timing.ease(Math.min(1, (ms + TOLERANCE.skewMs) / timing.duration));
  return tracks(samples, ids).flatMap(({ id, track }) => {
    if (track.length === 0) return [];
    const [start, end] = [track[0].f, track[track.length - 1].f];
    const travel = (k: (typeof BOX)[number]) => Math.abs(end[k] - start[k]);
    const off: string[] = [];
    const before = samples[samples.findIndex((s) => s.frames.has(id)) - 1];
    if (before) {
      const r = reach(track[0].time - before.time);
      const opens = (['width', 'height'] as const).some(
        (k) => start[k] <= r * end[k] + TOLERANCE.px,
      );
      if (!opens)
        off.push(`${id} first drawn ${fmt(start.width)}x${fmt(start.height)}, not from an edge`);
    }
    for (let i = 1; i < track.length; i++) {
      const [a, b] = [track[i - 1], track[i]];
      const r = reach(b.time - a.time);
      for (const k of BOX) {
        const step = Math.abs(b.f[k] - a.f[k]);
        if (step > r * travel(k) + TOLERANCE.px) {
          off.push(
            `${id} ${k} jumped ${fmt(a.f[k])} → ${fmt(b.f[k])} in ${fmt(b.time - a.time)}ms`,
          );
        }
      }
    }
    return off;
  });
}

/**
 * Sends the second action from the first animation frame `check.at` into
 * the first motion, inside that frame: a `waitFor` poll runs on a timer a
 * busy main thread can hold back past the whole motion, the frame loop is
 * the clock the motion itself runs on. `sent` is told the motion's span
 * just before.
 */
function sendInMotion(
  animations: Set<Animation>,
  check: InterruptCheck,
  sent: (span: { start: number; end: number }) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + 8000;
    const frame = (time: number) => {
      const span = motionSpan(animations);
      if (span && time - span.start >= check.at) {
        sent(span);
        Promise.resolve(check.then()).then(resolve, reject);
      } else if (performance.now() > deadline) {
        reject(new Error('the first action ran no transition'));
      } else {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  });
}

/** The interrupted motion, start to end, held to its band and to its clock. */
export async function runInterruptCheck(canvasElement: HTMLElement, check: InterruptCheck) {
  const roots = await uiCheckRoots(canvasElement);
  await waitForAnimationsEnabled(getPaneLayout(roots.app));
  const rec = recordMotion(roots, check.ids, check.locate);
  let firstEnd = 0;
  let sentAt = Infinity;
  try {
    await check.act();
    await sendInMotion(rec.animations, check, (span) => {
      firstEnd = span.end;
      sentAt = Number(document.timeline.currentTime);
    });
    await waitFor(
      () => {
        for (const id of check.ids) expect(check.locate(roots.app, id), id).toBeTruthy();
        expect(roots.app.querySelector('.pane-entering, .pane-shifting')).toBeNull();
        const last = rec.samples[rec.samples.length - 1];
        expect(last.time).toBeGreaterThan(motionSpan(rec.animations)!.end + 2 * TOLERANCE.skewMs);
      },
      { timeout: 8000 },
    );
  } finally {
    rec.stop();
  }
  // When the second action went out, on the animations' clock: whether its
  // answer then lands inside the motion is the app's latency, not the check's.
  const interrupted =
    sentAt < firstEnd ? [] : ['the second action went out after the first motion had ended'];
  const off = [
    ...interrupted,
    ...bandOff(rec.samples, check.ids),
    ...jumpsOff(rec.samples, check.ids, check.timing),
    ...nonMonotonic(rec.samples, check.ids),
  ];
  expect(off, off.slice(0, 16).join('\n')).toEqual([]);
}
