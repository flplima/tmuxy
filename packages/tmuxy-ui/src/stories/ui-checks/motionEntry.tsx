/**
 * The shape of an entry in the motion list (`motionList.tsx`), what "checked"
 * means, and the helpers its demos are built with: a piece moving on a
 * motion's timing, a pane scene from recorded states, a stage of plain pieces.
 */

import type { ReactNode } from 'react';
import type { Timeline } from 'animejs';
import type { Fixture } from '../fixtures/FixtureAdapter';
import { MotionDemo, SceneDemo, type SceneSides } from './MotionDemo';
import type { Build } from './demoParts';
import { glide, type Timing } from './motionReference';

/** How far the app is held to a motion. */
export type Checked = 'app' | 'reduced-motion' | 'documented';

export interface MotionEntry {
  id: string;
  name: string;
  area: string;
  /** What a person does, or what happens, for the motion to play. */
  when: string;
  /** The rule or token it comes from, by file. */
  source: string;
  timing: Timing;
  checked: Checked;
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

export const scene =
  (
    id: string,
    name: string,
    fixture: Fixture,
    from: string,
    to: string,
    build: (m: SceneSides, tl: Timeline) => void,
  ) =>
  () => <SceneDemo id={id} name={name} fixture={fixture} from={from} to={to} build={build} />;

export const piece = (id: string, name: string, build: Build, stage: ReactNode) => () => (
  <MotionDemo id={id} name={name} build={build}>
    {stage}
  </MotionDemo>
);

/** Panes that glide from where they were to where they end, on one clock. */
export const settle = (ids: string[], timing: Timing) => (m: SceneSides, tl: Timeline) => {
  for (const pane of ids) glide(tl, m.el(pane), m.before(pane)!, m.after(pane), timing);
};

export const CHECKED: Record<Checked, string> = {
  app: 'Checked against the app',
  'reduced-motion': 'Reduced motion checked; documented',
  documented: 'Documented only',
};
