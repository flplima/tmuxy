/**
 * A reference motion played over and over for the eye: from, the motion, a
 * hold at the end, back to from. A `LoopPlayer` owns one looping timeline and
 * plays it as the page's one playback says (`motionPlayback.ts`, set from
 * Storybook's toolbar): every player on the page pauses, resumes and changes
 * speed with it, at once.
 *
 * A loop never shares a timeline with a check: the check seeks a timeline of
 * its own (`referenceTimeline`), and a story hands the player a fresh one
 * built by the same motion only once the check has judged.
 */

import { createTimeline, type Timeline } from 'animejs';
import { getPlayback, subscribePlayback } from './motionPlayback';

/** How long the end of a motion stays on screen before the loop starts again. */
export const HOLD_MS = 700;

/** A timeline that loops forever, holding its end before each new pass. */
export const loopTimeline = (): Timeline =>
  createTimeline({ autoplay: false, loop: true, loopDelay: HOLD_MS });

/** Whether the page asks for no motion: a loop then shows the end and stays. */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every player with a timeline, for a check that holds all of a page's loops at once. */
export const livePlayers = new Set<LoopPlayer>();

export class LoopPlayer {
  private tl: Timeline | null = null;
  private stopFollowing: (() => void) | null = null;

  /** Plays `tl` in a loop as the page's playback says; under reduced motion, its end. */
  attach(tl: Timeline): void {
    this.tl?.revert();
    this.tl = tl;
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

  /** One pass: the motion and the hold after it, in the timeline's own ms. */
  get passMs(): number {
    return this.tl ? this.tl.iterationDuration + HOLD_MS : 0;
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
