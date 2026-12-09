/**
 * The shape of the motion list (`motionList.tsx`): each motion, what
 * "checked" means, and the demos that play them. A demo is a cycle: the
 * motion, then the motion(s) that bring the UI back where it began, each on
 * the app's own timing (or the proposal's, where the mock is ahead of the
 * app), so a pass ends where the next begins. Two motions
 * that are the halves of one cycle (split and close, zoom in and out, a menu
 * opening and closing) share one demo. Also the helpers the demos are built
 * with: a piece moving on a motion's timing, a demo over the whole mock with
 * its pieces, a pane scene from recorded states.
 */

import type { ReactNode } from 'react';
import type { Timeline } from 'animejs';
import type { Fixture } from '../fixtures/FixtureAdapter';
import { SceneDemo, type Cycle, type SceneStates } from './MotionDemo';
import { StageDemo, type Stage } from './mockStages';
import { handOf, type PointerShape } from './pointer';
import type { CycleStep } from './motionLoop';
import type { Moves, Timing } from './motionReference';

/** How far the app is held to a motion. */
export type Checked = 'app' | 'documented';

export interface MotionEntry {
  id: string;
  name: string;
  area: string;
  /** What a person does, or what happens, for the motion to play. */
  when: string;
  /** The rule or token it comes from, by file. */
  source: string;
  /** The timing its demo plays: the proposal's, where the mock is ahead of the app. */
  timing: Timing;
  checked: Checked;
  /** Where the mock is ahead of the app: the proposal it plays, and the app's motion today. */
  ahead?: Ahead;
}

/** A motion the mocks make as a proposal (`motionProposals.ts`) and the app does not make yet. */
export interface Ahead {
  /** The proposal's section on the page. */
  proposal: string;
  /** What the app does today, in a few words, and on what timing. */
  today: string;
  app: Timing;
}

/** One step of a demo's cycle, as the page lists it. */
export interface StepInfo {
  label: string;
  timing: Timing;
  /** The motion of the list this step plays, when it is one. */
  motion?: string;
  /** Where a way back's timing comes from, when it is not a motion of the list. */
  note?: string;
  /**
   * How long the pointer travels before the motion starts, inside the step
   * (it reaches the tab, presses, drags): the hand's pace, not the app's.
   */
  lead?: number;
}

/** A step and what it moves, over `S`: a stage of pieces, or a scene's panes. */
export interface Step<S> extends StepInfo {
  /** The motion, from `at`: after the step's `lead`. */
  play: (s: S, tl: Timeline, at: number) => void;
  /** The pointer, from the step's start (`start`) through its motion (from `at`). */
  hand?: (s: S, tl: Timeline, start: number, at: number) => void;
}

/** A step's pointer travel, said before its motion. */
export const leadText = (lead?: number) => (lead ? `the pointer moves for ${lead}ms, then ` : '');

/** How long a step lasts in its pass: the pointer's lead, then the motion. */
export const stepMs = (step: StepInfo) => (step.lead ?? 0) + step.timing.duration;

/** A step's lead and its motion written into `tl`, the step starting `start` ms in. */
export function playStep<S>(step: Step<S>, s: S, tl: Timeline, start: number) {
  const at = start + (step.lead ?? 0);
  step.hand?.(s, tl, start, at);
  step.play(s, tl, at);
}

/** One demo: the motions it plays (one row each in the table) and its cycle's steps, in order. */
export interface DemoEntry {
  id: string;
  name: string;
  motions: MotionEntry[];
  steps: StepInfo[];
  /** What drives it, when a mouse or a finger does: its demo draws a pointer. */
  hand?: 'mouse' | 'touch';
  Demo: () => ReactNode;
}

type Props = Record<string, { from: number | string; to: number | string } | number | string>;

const BOX = new Set(['left', 'top', 'width', 'height']);
const inPx = (key: string, v: number | string) =>
  BOX.has(key) && typeof v === 'number' ? `${v}px` : v;

/** One piece moving on the motion's timing, from `at` in the pass; box lengths in px. */
export const move = (tl: Timeline, el: HTMLElement, props: Props, timing: Timing, at = 0) => {
  const spelled = Object.fromEntries(
    Object.entries(props).map(([key, v]) => [
      key,
      typeof v === 'object' ? { from: inPx(key, v.from), to: inPx(key, v.to) } : v,
    ]),
  );
  tl.add(el, { ...spelled, duration: timing.duration, ease: timing.ease }, at);
};

/** A move run the other way. */
export const back = (moves: Moves): Moves =>
  Object.fromEntries(Object.entries(moves).map(([k, v]) => [k, { from: v.to, to: v.from }]));

/** A piece put back where `moves` start, at once: gone, as the app unmounts it. */
export const land = (tl: Timeline, el: HTMLElement, moves: Moves, at: number) => {
  tl.set(el, Object.fromEntries(Object.entries(moves).map(([k, v]) => [k, inPx(k, v.from)])), at);
};

const cycleOf = <S,>(steps: Step<S>[], s: S): CycleStep[] =>
  steps.map((step) => ({
    label: step.label,
    ms: stepMs(step),
    play: (tl, at) => playStep(step, s, tl, at),
  }));

export const listed = <S,>(steps: Step<S>[]): StepInfo[] =>
  steps.map(({ label, timing, motion, note, lead }) => ({ label, timing, motion, note, lead }));

/** Puts a demo's pieces where the app puts them, measured on its stage before the cycle is built. */
export type Place = (stage: HTMLElement) => void;

/** A demo over the whole mock, its pieces placed by `place`. */
export function pieceDemo(def: {
  id: string;
  name: string;
  motions: MotionEntry[];
  steps: Step<HTMLElement>[];
  stage: Stage;
  place?: Place;
}): DemoEntry {
  const cycle: Cycle = (stage) => {
    def.place?.(stage);
    return cycleOf(def.steps, stage);
  };
  return {
    id: def.id,
    name: def.name,
    motions: def.motions,
    steps: listed(def.steps),
    hand: handOf(def.stage.pointer),
    Demo: () => <StageDemo id={def.id} name={def.name} cycle={cycle} stage={def.stage} />,
  };
}

/** A demo over the mock of recorded states: `show` drawn, `states` measured. */
export function sceneDemo(def: {
  id: string;
  name: string;
  motions: MotionEntry[];
  fixture: Fixture;
  show: string;
  states: string[];
  steps: Step<SceneStates>[];
  pointer?: PointerShape;
  /** Puts the pointer where a pass starts, once the scene is measured. */
  place?: (s: SceneStates) => void;
}): DemoEntry {
  const cycle = (s: SceneStates) => {
    def.place?.(s);
    return cycleOf(def.steps, s);
  };
  return {
    id: def.id,
    name: def.name,
    motions: def.motions,
    steps: listed(def.steps),
    hand: handOf(def.pointer),
    Demo: () => (
      <SceneDemo
        id={def.id}
        name={def.name}
        fixture={def.fixture}
        show={def.show}
        states={def.states}
        cycle={cycle}
        pointer={def.pointer}
      />
    ),
  };
}

/** A demo of one motion and its way back, named after it. */
export const single = (
  motion: MotionEntry,
  steps: Step<HTMLElement>[],
  stage: Stage,
  place?: Place,
): DemoEntry =>
  pieceDemo({ id: motion.id, name: motion.name, motions: [motion], steps, stage, place });

export const CHECKED: Record<Checked, string> = {
  app: 'Checked against the app',
  documented: 'Documented only',
};
