/**
 * A proposal's two demos, today's motion above and the proposal below, over
 * the same scene at the same size, starting their passes together
 * (`PassSync`). A step shorter than its partner is padded with a hold, so the
 * two stay in step.
 */

import { useCallback, useMemo, type ReactNode } from 'react';
import type { Fixture } from '../fixtures/FixtureAdapter';
import { SceneDemo, type SceneStates } from './MotionDemo';
import { StageDemo, type Stage } from './mockStages';
import { PassSync, type CycleStep } from './motionLoop';
import type { Step } from './motionEntry';

/** A side's steps as a cycle, each step's slot as long as the longer of the pair's. */
const slotted = <T,>(steps: Step<T>[], other: Step<T>[], s: T): CycleStep[] =>
  steps.map((step, i) => ({
    label: step.label,
    ms: step.timing.duration,
    slot: Math.max(step.timing.duration, other[i].timing.duration),
    play: (tl, t) => step.play(s, tl, t),
  }));

const Side = ({ which, children }: { which: string; children: ReactNode }) => (
  <div data-proposal-side={which}>
    <p style={{ margin: '12px 0 0' }}>
      <strong>{which}</strong>
    </p>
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
}) {
  const together = useMemo(() => new PassSync(2), []);
  const now = useCallback((s: SceneStates) => slotted(p.now, p.proposed, s), [p.now, p.proposed]);
  const proposed = useCallback(
    (s: SceneStates) => slotted(p.proposed, p.now, s),
    [p.now, p.proposed],
  );
  const scene = { fixture: p.fixture, show: p.show, states: p.states, together };
  return (
    <>
      <Side which="Now">
        <SceneDemo id={`${p.id}-now`} name={`${p.name}, now`} cycle={now} {...scene} />
      </Side>
      <Side which="Proposed">
        <SceneDemo
          id={`${p.id}-proposed`}
          name={`${p.name}, proposed`}
          cycle={proposed}
          {...scene}
        />
      </Side>
    </>
  );
}

/** Two demos over the whole mock and its pieces, today's above the proposal. */
export function PiecePair(p: {
  id: string;
  name: string;
  stage: Stage;
  now: Step<HTMLElement>[];
  proposed: Step<HTMLElement>[];
}) {
  const together = useMemo(() => new PassSync(2), []);
  const now = useCallback((s: HTMLElement) => slotted(p.now, p.proposed, s), [p.now, p.proposed]);
  const proposed = useCallback(
    (s: HTMLElement) => slotted(p.proposed, p.now, s),
    [p.now, p.proposed],
  );
  return (
    <>
      <Side which="Now">
        <StageDemo
          id={`${p.id}-now`}
          name={`${p.name}, now`}
          cycle={now}
          together={together}
          stage={p.stage}
        />
      </Side>
      <Side which="Proposed">
        <StageDemo
          id={`${p.id}-proposed`}
          name={`${p.name}, proposed`}
          cycle={proposed}
          together={together}
          stage={p.stage}
        />
      </Side>
    </>
  );
}
