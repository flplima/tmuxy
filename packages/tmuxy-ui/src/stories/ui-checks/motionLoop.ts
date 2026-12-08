/**
 * A reference motion played over and over for the eye: a hold on where it
 * starts, the motion, a hold at the end, back to the start. A `LoopPlayer`
 * owns one looping timeline and plays it as the page's one playback says (`motionPlayback.ts`, set from
 * Storybook's toolbar): every player on the page pauses, resumes and changes
 * speed with it, at once.
 *
 * A loop never shares a timeline with a check: the check seeks a timeline of
 * its own (`referenceTimeline`), and a story hands the player a fresh one
 * built by the same motion only once the check has judged.
 */

import { createTimeline, type Timeline } from 'animejs';
import { getPlayback, subscribePlayback } from './motionPlayback';

/** How long the start of a motion stays on screen, each pass, before it plays. */
export const START_HOLD_MS = 3000;

/** How long the end of a motion stays on screen before the loop starts again. */
export const HOLD_MS = 700;

/** A motion for the eye: the looping timeline, and how long the motion alone lasts. */
export interface Loop {
  tl: Timeline;
  motionMs: number;
}

/**
 * The motion `build` writes, played in a loop: it sits in the looping
 * timeline `START_HOLD_MS` in, so the hold is part of the timeline and slows
 * with it at 0.25x and 0.5x. Only the loop has the hold: a check seeks a
 * timeline `build` writes on its own (`referenceTimeline`), which starts at 0.
 */
export function loopTimeline(build: (tl: Timeline) => void): Loop {
  const motion = createTimeline({ autoplay: false });
  build(motion);
  const tl = createTimeline({ autoplay: false, loop: true, loopDelay: HOLD_MS });
  tl.sync(motion, START_HOLD_MS);
  return { tl, motionMs: motion.iterationDuration };
}

/** Whether the page asks for no motion: a loop then shows the end and stays. */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every player with a timeline, for a check that holds all of a page's loops at once. */
export const livePlayers = new Set<LoopPlayer>();

export class LoopPlayer {
  private tl: Timeline | null = null;
  private motionMs = 0;
  private stopFollowing: (() => void) | null = null;

  /** Plays `tl` in a loop as the page's playback says; under reduced motion, its end. */
  attach({ tl, motionMs }: Loop): void {
    this.tl?.revert();
    this.tl = tl;
    this.motionMs = motionMs;
    livePlayers.add(this);
    this.stopFollowing ??= subscribePlayback(this.follow);
    if (reducedMotion()) tl.seek(tl.iterationDuration);
    this.follow();
  }

  /** Stops the loop, takes its styles off the pieces it moved, and forgets it. */
  detach(): void {
    this.tl?.revert();
    this.tl = null;
    livePlayers.delete(this);
    this.stopFollowing?.();
    this.stopFollowing = null;
  }

  /** Pauses the loop where the motion ends: the still page an accessibility scan reads. */
  showEnd(): void {
    if (!this.tl) return;
    this.tl.pause();
    this.tl.seek(this.tl.iterationDuration);
  }

  /** The loop's clock, in ms since its first pass began. */
  get clock(): number {
    return this.tl?.currentTime ?? 0;
  }

  /** How long the motion alone lasts, in the timeline's own ms. */
  get motion(): number {
    return this.motionMs;
  }

  /** One pass: the hold on the start, the motion and the hold after it, in the timeline's own ms. */
  get passMs(): number {
    return this.tl ? START_HOLD_MS + this.motionMs + HOLD_MS : 0;
  }

  /**
   * Which pass the loop is in at `ms` on its own clock, and the elements as
   * it draws them there: the timeline is paused and seeked, so a check reads
   * any moment of a pass without waiting for it. `resume` hands it back to
   * the page's playback.
   */
  at(ms: number): number {
    if (!this.tl) return -1;
    this.tl.pause();
    this.tl.seek(ms);
    return this.tl.currentIteration;
  }

  resume(): void {
    this.follow();
  }

  /** Puts the loop just before its motion, so a check sees it move without sitting through the hold. */
  skipToMotion(): void {
    this.tl?.seek(Math.max(0, START_HOLD_MS - 50));
  }

  /** Puts the page's playback on the timeline: its speed, and paused or playing. */
  private follow = (): void => {
    const tl = this.tl;
    if (!tl) return;
    const { paused, speed } = getPlayback();
    tl.speed = speed;
    if (reducedMotion()) return;
    if (paused) tl.pause();
    else tl.play();
  };
}
