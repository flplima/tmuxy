/**
 * A reference motion played over and over for the eye: from, the motion, a
 * hold at the end, back to from. A `LoopPlayer` owns one looping timeline
 * and the pause and speed a person picks with `LoopControls`.
 *
 * A loop never shares a timeline with a check: the check seeks a timeline of
 * its own (`referenceTimeline`), and a story hands the player a fresh one
 * built by the same motion only once the check has judged.
 */

import { createTimeline, type Timeline } from 'animejs';

/** The speeds a person can pick, 1x first chosen. */
export const SPEEDS = [0.25, 0.5, 1] as const;
export type Speed = (typeof SPEEDS)[number];

/** How long the end of a motion stays on screen before the loop starts again. */
export const HOLD_MS = 700;

/** A timeline that loops forever, holding its end before each new pass. */
export const loopTimeline = (): Timeline =>
  createTimeline({ autoplay: false, loop: true, loopDelay: HOLD_MS });

/** Whether the page asks for no motion: a loop then shows the end and stays. */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface LoopState {
  /** No timeline yet: the controls wait for one. */
  ready: boolean;
  paused: boolean;
  speed: Speed;
}

export class LoopPlayer {
  private tl: Timeline | null = null;
  private state: LoopState = { ready: false, paused: false, speed: 1 };
  private readonly listeners = new Set<() => void>();

  /** Plays `tl` in a loop at the speed and pause already picked; under reduced motion, its end. */
  attach(tl: Timeline): void {
    this.tl?.revert();
    this.tl = tl;
    tl.speed = this.state.speed;
    if (reducedMotion()) {
      tl.seek(tl.iterationDuration);
    } else if (!this.state.paused) {
      tl.play();
    }
    this.set({ ready: true });
  }

  /** Stops the loop, takes its styles off the pieces it moved, and forgets it. */
  detach(): void {
    this.tl?.revert();
    this.tl = null;
    this.set({ ready: false });
  }

  setSpeed(speed: Speed): void {
    if (this.tl) this.tl.speed = speed;
    this.set({ speed });
  }

  setPaused(paused: boolean): void {
    if (this.tl && !reducedMotion()) {
      if (paused) this.tl.pause();
      else this.tl.play();
    }
    this.set({ paused });
  }

  /** The looping timeline's own clock, in ms since its first pass began. */
  get clock(): number {
    return this.tl?.currentTime ?? 0;
  }

  /** One pass: the motion and the hold after it, in the timeline's own ms. */
  get passMs(): number {
    return this.tl ? this.tl.iterationDuration + HOLD_MS : 0;
  }

  getState = (): LoopState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: Partial<LoopState>): void {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((l) => l());
  }
}
