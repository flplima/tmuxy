/**
 * A proposal's two demos side by side, the app's motion today on the left
 * and the mock's (the proposal) on the right, over the same scene at the same size, starting their passes
 * together (`PassSync`). A step shorter than its partner is padded with a
 * hold, so the two stay in step. On a narrow page they stack.
 */

import { useCallback, useMemo, type ReactNode } from 'react';
import type { Fixture } from '../fixtures/FixtureAdapter';
import { SceneDemo, type SceneStates } from './MotionDemo';
import { StageDemo, type Stage } from './mockStages';
import { PassSync, type CycleStep } from './motionLoop';
import type { PointerShape } from './pointer';
import { playStep, stepMs, type Place, type Step } from './motionEntry';

/** A side's steps as a cycle, each step's slot as long as the longer of the pair's. */
const slotted = <T,>(steps: Step<T>[], other: Step<T>[], s: T): CycleStep[] =>
  steps.map((step, i) => ({
    label: step.label,
    ms: stepMs(step),
    slot: Math.max(stepMs(step), stepMs(other[i])),
    play: (tl, t) => playStep(step, s, tl, t),
  }));

/** What each side is called on the page. */
const SIDE = { now: 'App today', proposed: 'Mock (proposed)' } as const;

const Side = ({ which, children }: { which: keyof typeof SIDE; children: ReactNode }) => (
  <div data-proposal-side={which}>
    <p style={{ margin: '12px 0 0' }}>
      <strong>{SIDE[which]}</strong>
    </p>
    {children}
  </div>
);

/** The pair, side by side. */
const Pair = ({ children }: { children: ReactNode }) => (
  <div className="mp-pair" data-proposal-pair>
    {children}
  </div>
);

/** Two demos over the mock of recorded states, today's above the proposal. */
export function ScenePair(p: {
  id: string;
  name: string;
  fixture: Fixture;
  show: string;
  states: string[];
  now: Step<SceneStates>[];
  proposed: Step<SceneStates>[];
  pointer?: PointerShape;
}) {
  const together = useMemo(() => new PassSync(2), []);
  const now = useCallback((s: SceneStates) => slotted(p.now, p.proposed, s), [p.now, p.proposed]);
  const proposed = useCallback(
    (s: SceneStates) => slotted(p.proposed, p.now, s),
    [p.now, p.proposed],
  );
  const scene = {
    fixture: p.fixture,
    show: p.show,
    states: p.states,
    together,
    pointer: p.pointer,
  };
  return (
    <Pair>
      <Side which="now">
        <SceneDemo id={`${p.id}-now`} name={`${p.name}, now`} cycle={now} {...scene} />
      </Side>
      <Side which="proposed">
        <SceneDemo
          id={`${p.id}-proposed`}
          name={`${p.name}, proposed`}
          cycle={proposed}
          {...scene}
        />
      </Side>
    </Pair>
  );
}

/** Two demos over the whole mock and its pieces (placed by `place`), today's above the proposal. */
export function PiecePair(p: {
  id: string;
  name: string;
  stage: Stage;
  /** Today's stage, where it differs from the proposal's (a stack sized as tmux does it now). */
  nowStage?: Stage;
  place?: Place;
  now: Step<HTMLElement>[];
  proposed: Step<HTMLElement>[];
}) {
  const together = useMemo(() => new PassSync(2), []);
  const { place } = p;
  const now = useCallback(
    (s: HTMLElement) => {
      place?.(s);
      return slotted(p.now, p.proposed, s);
    },
    [p.now, p.proposed, place],
  );
  const proposed = useCallback(
    (s: HTMLElement) => {
      place?.(s);
      return slotted(p.proposed, p.now, s);
    },
    [p.now, p.proposed, place],
  );
  return (
    <Pair>
      <Side which="now">
        <StageDemo
          id={`${p.id}-now`}
          name={`${p.name}, now`}
          cycle={now}
          together={together}
          stage={p.nowStage ?? p.stage}
        />
      </Side>
      <Side which="proposed">
        <StageDemo
          id={`${p.id}-proposed`}
          name={`${p.name}, proposed`}
          cycle={proposed}
          together={together}
          stage={p.stage}
        />
      </Side>
    </Pair>
  );
}
