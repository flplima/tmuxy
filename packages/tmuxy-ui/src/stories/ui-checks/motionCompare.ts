/**
 * The app's motion compared with the mock's anime.js timeline, its written
 * reference. The app's elements are sampled every animation frame, each
 * sample stamped with the document timeline's time; the timeline is then
 * seeked to each sample's time, and the mock's element read there. Seeking
 * makes the reference exact at any time, so the check does not depend on how
 * many frames a loaded machine paints.
 *
 * Time zero is the start of the app's first transition of the motion (read
 * off the CSS transitions themselves), so a motion that starts late is not
 * compared against a reference that has already moved.
 */

import type { Timeline } from 'animejs';
import { relativeBox, type Roots } from './drawnCompare';

/** What one element is drawn as at one moment. */
export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
}
type Prop = keyof Frame;
const PROPS: Prop[] = ['left', 'top', 'width', 'height', 'opacity'];

export interface Sample {
  /** `document.timeline.currentTime` of the frame. */
  time: number;
  frames: Map<string, Frame>;
}

/** The tolerances every motion check uses, and why. */
export const TOLERANCE = {
  /** Boxes are fractional on both sides; anime's bezier solver and Chrome's agree well under it. */
  px: 1,
  /** Opacity is a float on both sides; a frame of the 80ms focus cue is ~0.2, far over it. */
  opacity: 0.02,
  /**
   * One 60Hz frame: an element's transition may start on the frame after the
   * first one's (the FLIP restore lands a commit later), and the reference
   * is read at the sample's time plus or minus this.
   */
  skewMs: 17,
};

/** Finds an element of the motion by id, in the app or in the mock. */
export type Locate = (root: HTMLElement, id: string) => HTMLElement | null;

export function readFrame(el: HTMLElement, root: HTMLElement): Frame {
  return { ...relativeBox(el, root), opacity: parseFloat(getComputedStyle(el).opacity) };
}

/** When each recorded animation started: one the app takes off its element once over loses its own. */
const startedAt = new WeakMap<Animation, number>();

/**
 * Samples the app's elements every frame, and keeps every CSS animation that
 * runs on them, for the time it started. Also on each DOM change: a short
 * transition can begin and end between two frames of a loaded machine.
 */
export function recordMotion(roots: Roots, ids: string[], locate: Locate) {
  const samples: Sample[] = [];
  const animations = new Set<Animation>();
  const collect = () => {
    for (const id of ids) {
      locate(roots.app, id)
        ?.getAnimations()
        .forEach((a) => animations.add(a));
    }
    for (const a of animations) {
      if (a.startTime !== null) startedAt.set(a, Number(a.startTime));
    }
  };
  const observer = new MutationObserver(collect);
  observer.observe(roots.app, { subtree: true, childList: true, attributes: true });
  let live = true;
  const frame = (time: number) => {
    if (!live) return;
    collect();
    const frames = new Map<string, Frame>();
    for (const id of ids) {
      const el = locate(roots.app, id);
      if (el) frames.set(id, readFrame(el, roots.app));
    }
    samples.push({ time, frames });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    samples,
    animations,
    stop: () => {
      live = false;
      observer.disconnect();
    },
  };
}

/** A transition of what the check compares (not the focus cue's colour), or a keyframe animation. */
export const ofTheMotion = (a: Animation) =>
  !(a instanceof CSSTransition) || (PROPS as string[]).includes(a.transitionProperty);

/** The moment the motion started, and when its last animation ended, on the document timeline. */
export function motionSpan(animations: Iterable<Animation>): { start: number; end: number } | null {
  let start = Infinity;
  let end = -Infinity;
  for (const a of animations) {
    const s = a.startTime === null ? startedAt.get(a) : Number(a.startTime);
    if (s === undefined || !ofTheMotion(a)) continue;
    const timing = a.effect?.getComputedTiming();
    start = Math.min(start, s);
    end = Math.max(end, s + Number(timing?.endTime ?? 0));
  }
  return Number.isFinite(start) ? { start, end } : null;
}

/** The mock's frames with the timeline seeked to `t`. */
function referenceAt(tl: Timeline, t: number, roots: Roots, ids: string[], locate: Locate) {
  tl.seek(Math.max(0, Math.min(t, tl.duration)));
  const out = new Map<string, Frame>();
  for (const id of ids) {
    const el = locate(roots.mock, id);
    if (el) out.set(id, readFrame(el, roots.mock));
  }
  return out;
}

const tol = (p: Prop) => (p === 'opacity' ? TOLERANCE.opacity : TOLERANCE.px);
const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

/**
 * Every sample against the reference read at its time give or take the
 * skew: inside the band the reference sweeps over that window, within the
 * tolerance. Returns one line per sample and element that falls outside.
 */
export function compareMotion(
  tl: Timeline,
  samples: Sample[],
  t0: number,
  roots: Roots,
  ids: string[],
  locate: Locate,
): string[] {
  const misses: string[] = [];
  for (const s of samples) {
    const t = s.time - t0;
    if (t < 0) continue;
    const window = [t - TOLERANCE.skewMs, t, t + TOLERANCE.skewMs].map((at) =>
      referenceAt(tl, at, roots, ids, locate),
    );
    for (const [id, real] of s.frames) {
      for (const p of PROPS) {
        const refs = window.map((w) => w.get(id)?.[p]).filter((v): v is number => v !== undefined);
        if (refs.length === 0) continue;
        const lo = Math.min(...refs) - tol(p);
        const hi = Math.max(...refs) + tol(p);
        if (real[p] < lo || real[p] > hi) {
          misses.push(
            `${id} ${p} at ${fmt(t)}ms: app ${fmt(real[p])}, mock ${refs.map(fmt).join('…')}`,
          );
        }
      }
    }
  }
  return misses;
}

/**
 * Each property of each element moves one way only: a box that overshoots
 * and comes back, or a fade that dips, is a glitch whatever the reference.
 */
export function nonMonotonic(samples: Sample[], ids: string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const track = samples.map((s) => s.frames.get(id)).filter((f): f is Frame => !!f);
    for (const p of PROPS) {
      let last = track[0]?.[p];
      let way = 0;
      for (const f of track.slice(1)) {
        const step = f[p] - last;
        if (Math.abs(step) <= tol(p)) continue;
        if (way !== 0 && Math.sign(step) !== way) {
          out.push(`${id} ${p} went back: ${fmt(last)} → ${fmt(f[p])}`);
        }
        way = Math.sign(step);
        last = f[p];
      }
    }
  }
  return out;
}
