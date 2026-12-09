/**
 * A reference motion played over and over for the eye, as a cycle: a hold on
 * where it starts, the motion, a hold, the motion(s) that bring it back, and
 * the next pass begins where the last one ended, so nothing ever snaps. A
 * `LoopPlayer` owns one looping timeline and plays it as the page's one
 * playback says (`motionPlayback.ts`, set from Storybook's toolbar): every
 * player on the page pauses, resumes and changes speed with it, at once.
 *
 * A loop never shares a timeline with a check: the check seeks a timeline of
 * its own (`referenceTimeline`), which starts at zero, and a story hands the
 * player a fresh cycle built from the same references only once the check has judged.
 */

import { createTimeline, type Timeline } from 'animejs';
import { getPlayback, subscribePlayback } from './motionPlayback';

/** How long a cycle holds still between two states: on its start before it plays, and between steps. */
export const HOLD_MS = 1000;

/**
 * One step of a cycle: a motion, `ms` long, written into the cycle's timeline
 * `at` ms in. A `slot` longer than `ms` is filled with a hold after it, so two
 * demos played side by side keep their steps in step.
 */
export interface CycleStep {
  label: string;
  ms: number;
  slot?: number;
  play: (tl: Timeline, at: number) => void;
}

/** A stretch of a pass: a step, or a hold (nothing moves). */
export interface Segment {
  label: string;
  start: number;
  end: number;
  hold: boolean;
}

/** A cycle for the eye: the looping timeline, its stretches, and where its first motion ends. */
export interface Loop {
  tl: Timeline;
  segments: Segment[];
  /** One pass: every hold and step, in the timeline's own ms. */
  passMs: number;
  /** Where the first step ends: what a still page shows. */
  stillMs: number;
}

export const HOLD = 'hold';

/**
 * A pass's stretches: `HOLD_MS` on the start, then each step with `HOLD_MS`
 * between. A cycle of one step (a spinner, a blink, a flash that
 * ends where it began) holds its end too, as it always has.
 */
function segmentsOf(steps: { label: string; ms: number; slot?: number }[]): Segment[] {
  const out: Segment[] = [];
  let t = 0;
  const push = (label: string, ms: number, hold: boolean) => {
    out.push({ label, start: t, end: t + ms, hold });
    t += ms;
  };
  push(HOLD, HOLD_MS, true);
  steps.forEach((step, i) => {
    if (i > 0) push(HOLD, HOLD_MS, true);
    push(step.label, step.ms, false);
    if (step.slot && step.slot > step.ms) push(HOLD, step.slot - step.ms, true);
  });
  if (steps.length === 1) push(HOLD, HOLD_MS, true);
  return out;
}

/** The label of the stretch at `ms` into a pass; a step that lands at once is named the moment it lands. */
function labelAt(segments: Segment[], ms: number): string {
  const landing = segments.find((s) => !s.hold && s.start === s.end && s.start === ms);
  const during = segments.find((s) => s.start <= ms && ms < s.end);
  return (landing ?? during ?? segments[segments.length - 1]).label;
}

/**
 * The steps played in a loop: each sits in the looping timeline at its
 * stretch, so the holds are part of the timeline and slow down with it at
 * 0.25x and 0.5x. Only the loop has the holds: a check seeks a timeline a
 * reference writes on its own, which starts at 0.
 */
export function cycleTimeline(steps: CycleStep[]): Loop {
  const tl = createTimeline({ autoplay: false, loop: true });
  const segments = segmentsOf(steps);
  const moving = segments.filter((s) => !s.hold);
  steps.forEach((step, i) => step.play(tl, moving[i].start));
  const passMs = segments[segments.length - 1].end;
  // The pass is as long as its stretches, a trailing hold or a step that lands at once included.
  tl.add({ duration: passMs }, 0);
  return { tl, segments, passMs, stillMs: moving[0].end };
}

/**
 * The mock draws each cursor on the grid, over its pane's resting place. This
 * returns what keeps them on their panes: called after the timeline writes a
 * frame, it moves every cursor by as much as its pane is off its resting
 * place, and fades it with the pane.
 */
function cursorsOnPanes(owner: HTMLElement): () => void {
  const pairs = [...owner.querySelectorAll<HTMLElement>('.uim-term-cursor[data-pane-id]')].flatMap(
    (cursor) => {
      const pane = cursor.parentElement?.querySelector<HTMLElement>(
        `.uim-pane[data-pane-id="${CSS.escape(cursor.dataset.paneId!)}"]`,
      );
      if (!pane) return [];
      // Its resting place in CSS pixels, read once: a frame then reads only
      // what the timeline wrote inline, and forces no layout.
      const { left, top } = pane.style;
      pane.style.left = '';
      pane.style.top = '';
      const css = getComputedStyle(pane);
      const rest = { left: parseFloat(css.left), top: parseFloat(css.top) };
      pane.style.left = left;
      pane.style.top = top;
      return [{ cursor, pane, rest }];
    },
  );
  return () => {
    for (const { cursor, pane, rest } of pairs) {
      const dx = pane.style.left ? parseFloat(pane.style.left) - rest.left : 0;
      const dy = pane.style.top ? parseFloat(pane.style.top) - rest.top : 0;
      cursor.style.translate = dx || dy ? `${dx}px ${dy}px` : '';
      // Only a pane the timeline fades: a demo may blink the cursor itself.
      if (pane.style.opacity) cursor.style.opacity = pane.style.opacity;
    }
  };
}

/** Whether the page asks for no motion: a loop then shows where its first motion ends, and stays. */
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every player with a timeline, for a check that holds all of a page's loops at once. */
export const livePlayers = new Set<LoopPlayer>();

/** Whether every loop plays wherever it is on the page: a check that times them all at once. */
let everyLoopNear = false;

/** Plays every loop, near the viewport or not (`on`), or only those near it again. */
export function playEveryLoop(on: boolean): void {
  everyLoopNear = on;
  livePlayers.forEach((p) => p.resume());
}

/**
 * Demos that start their passes together (a motion as the app makes it, and
 * as a proposal would): once every one of them has its loop, each starts its
 * pass again from the beginning, on the same frame.
 */
export class PassSync {
  private readonly joined = new Set<LoopPlayer>();
  constructor(private readonly size: number) {}

  /** Counts `player` in; returns what takes it out again. */
  join(player: LoopPlayer): () => void {
    this.joined.add(player);
    player.sync = this;
    if (this.joined.size === this.size) this.joined.forEach((p) => p.restart());
    this.follow();
    return () => {
      this.joined.delete(player);
      player.sync = null;
      this.follow();
    };
  }

  /** Whether any of the demos is near the viewport: then they all play, and stay in step. */
  get near(): boolean {
    return [...this.joined].some((p) => p.isNear);
  }

  /** Puts the page's playback on every demo again, after one came near or went away. */
  follow(): void {
    this.joined.forEach((p) => p.resume());
  }
}

export class LoopPlayer {
  private loop: Loop | null = null;
  private stopFollowing: (() => void) | null = null;
  private label = '';
  /**
   * Puts the cursors on their panes. The timeline calls it before it writes
   * its pieces, so a seek calls it again once they are written.
   */
  private placeCursors: () => void = () => {};
  private readonly stepListeners = new Set<() => void>();
  /** Whether the demo is near the viewport: a loop far from it holds still and costs nothing. */
  private near = true;
  /** The demos this one starts its passes with: it plays while any of them is near. */
  sync: PassSync | null = null;
  /** What the loop moves: the element a check reads it by. */
  owner: HTMLElement | null = null;
  /** What the loop is called, for a check's message. */
  name = '';

  /** Plays `loop` as the page's playback says; under reduced motion, where its first motion ends. */
  attach(loop: Loop, owner: HTMLElement, name: string): void {
    this.loop?.tl.revert();
    this.loop = loop;
    this.owner = owner;
    this.name = name;
    livePlayers.add(this);
    this.stopFollowing ??= subscribePlayback(this.follow);
    const placeCursors = cursorsOnPanes(owner);
    this.placeCursors = placeCursors;
    loop.tl.onUpdate = () => {
      placeCursors();
      this.setStep(labelAt(loop.segments, loop.tl.iterationCurrentTime));
    };
    loop.tl.seek(reducedMotion() ? loop.stillMs : 0);
    this.follow();
  }

  /** Stops the loop, takes its styles off the pieces it moved, and forgets it. */
  detach(): void {
    this.loop?.tl.revert();
    for (const cursor of this.owner?.querySelectorAll<HTMLElement>('.uim-term-cursor') ?? []) {
      cursor.style.translate = '';
      cursor.style.opacity = '';
    }
    this.loop = null;
    livePlayers.delete(this);
    this.stopFollowing?.();
    this.stopFollowing = null;
  }

  /** Pauses the loop where its first motion ends: the still page an accessibility scan reads. */
  showEnd(): void {
    if (!this.loop) return;
    this.loop.tl.pause();
    this.loop.tl.seek(this.loop.stillMs);
  }

  /** The loop's clock, in ms since its first pass began. */
  get clock(): number {
    return this.loop?.tl.currentTime ?? 0;
  }

  /** The stretches of one pass, in the timeline's own ms. */
  get segments(): Segment[] {
    return this.loop?.segments ?? [];
  }

  /** One pass: every hold and step, in the timeline's own ms. */
  get passMs(): number {
    return this.loop?.passMs ?? 0;
  }

  /** The step the loop is in, as the demo names it. */
  get step(): string {
    return this.label;
  }

  subscribeStep = (listener: () => void): (() => void) => {
    this.stepListeners.add(listener);
    return () => this.stepListeners.delete(listener);
  };

  /**
   * Which pass the loop is in at `ms` on its own clock, and the elements as
   * it draws them there: the timeline is paused and seeked, so a check reads
   * any moment of a pass without waiting for it. `resume` hands it back to
   * the page's playback.
   */
  at(ms: number): number {
    if (!this.loop) return -1;
    this.loop.tl.pause();
    this.loop.tl.seek(ms);
    this.placeCursors();
    return this.loop.tl.currentIteration;
  }

  /**
   * The elements as the pass draws them at its very end. A looping timeline
   * seeked to its pass's length is already on the next pass's first frame, so
   * the loop is one pass long while it is read there.
   */
  atPassEnd(): void {
    const tl = this.loop?.tl;
    if (!tl) return;
    const count = tl.iterationCount;
    tl.pause();
    tl.iterationCount = 1;
    tl.seek(this.passMs);
    this.placeCursors();
    tl.iterationCount = count;
  }

  resume(): void {
    this.follow();
  }

  /** Starts the pass again from its beginning (where its first motion ends, under reduced motion). */
  restart(): void {
    this.loop?.tl.seek(reducedMotion() ? this.loop.stillMs : 0);
  }

  /** Plays the loop while its demo is near the viewport (`near`), and holds it while it is not. */
  setNear(near: boolean): void {
    this.near = near;
    if (this.sync) this.sync.follow();
    else this.follow();
  }

  get isNear(): boolean {
    return this.near;
  }

  /** Puts the loop just before its first motion, so a check sees it move without sitting through the hold. */
  skipToMotion(): void {
    this.loop?.tl.seek(Math.max(0, HOLD_MS - 50));
  }

  private setStep(label: string): void {
    if (label === this.label) return;
    this.label = label;
    this.stepListeners.forEach((l) => l());
  }

  /** Puts the page's playback on the timeline: its speed, and paused or playing. */
  private follow = (): void => {
    const tl = this.loop?.tl;
    if (!tl) return;
    const { paused, speed } = getPlayback();
    tl.speed = speed;
    if (reducedMotion()) return;
    if (paused || !(everyLoopNear || (this.sync?.near ?? this.near))) tl.pause();
    else tl.play();
  };
}
