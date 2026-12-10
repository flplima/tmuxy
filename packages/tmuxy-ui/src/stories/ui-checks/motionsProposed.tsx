/**
 * Proposed motions: what each changes, why, how the app would do it, and its
 * pair of demos, the app's motion today on the left and the mock's (the
 * proposal) on the right, over the same scene at the same size, starting their passes
 * together (`ProposalPair.tsx`). Every other mock of these motions plays the
 * proposal too. Shown on the `Every motion` page by `MotionProposals.tsx`.
 */

import type { ReactNode } from 'react';
import { asFixture } from '../fixtures/FixtureAdapter';
import panes from '../fixtures/gen/ui-check-panes.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import { FLOAT_SCENE } from './mockStages';
import { listed, type StepInfo } from './motionEntry';
import { PiecePair, ScenePair } from './ProposalPair';
import * as S from './proposalSteps';
import { FLOAT_HIDDEN } from './motionReference';
import { FLOAT_SCALE, REDUCED_FADE } from './motionSpecs';
import { GROUP_PROPOSALS } from './motionsGroups';
import { FLOAT_QUEUE_PROPOSALS } from './motionsFloatQueue';
import { STACK_PROPOSALS } from './stackProposals';

type Cost = 'small' | 'medium' | 'large';

/** One row of the summary table: a motion of the catalogue, today and proposed. */
export interface ProposalRow {
  motion: string;
  now: string;
  proposed: string;
  why: string;
  /** Where this motion alone costs less, or touches fewer files, than its proposal as a whole. */
  cost?: Cost;
  files?: string;
}

export interface Proposal {
  id: string;
  name: string;
  rows: ProposalRow[];
  cost: Cost;
  /** The app's files it would touch. */
  files: string;
  today: string;
  change: string;
  reduced: string;
  build: string;
  now: StepInfo[];
  proposed: StepInfo[];
  Demo: () => ReactNode;
}

const ms = (t: { duration: number }) => `${t.duration}ms`;
const PANES = asFixture(panes);
const MOVES = asFixture(moves);
const SPLIT_STATES = ['one', 'side-by-side'];
const SWAP_STATES = ['two', 'swapped'];

export const PROPOSALS: Proposal[] = [
  {
    id: 'proposal-split',
    name: 'Split and close',
    rows: [
      {
        motion: 'Split',
        now: `starts over the whole pane it splits, ${ms(S.SPLIT_NOW[0].timing)}`,
        proposed: `opens from the split side's edge, ${ms(S.SPLIT_PROPOSED[0].timing)}`,
        why: 'it opens where it will sit',
        cost: 'small',
        files: 'components/paneTransitions.ts',
      },
      {
        motion: 'Close',
        now: `gone at once; the pane left grows, ${ms(S.SPLIT_NOW[1].timing)}`,
        proposed: `folds to its outer edge and fades, ${ms(S.SPLIT_PROPOSED[1].timing)}`,
        why: 'nothing pops; exits shorter',
        files: 'components/PaneLayoutMorph.ts',
      },
    ],
    cost: 'medium',
    files: 'components/paneTransitions.ts, components/PaneLayoutMorph.ts',
    today:
      'A new pane starts as a see-through copy of the whole pane it splits from, then shrinks into its half. The curve puts a third of the travel in the first frame, so the eye sees a pane appear over the old one, not a pane opening on the right. A closed pane is gone in the first frame, and the pane left grows into an empty hole.',
    change:
      'The new pane opens out of the edge on the side it was split to: its edge and the old pane’s edge move together, so the gap between them is always the gutter. A closed pane runs the same motion back: it folds to its outer edge as the pane left takes its room, a little faster, and fades before it is a sliver.',
    reduced: `The boxes take their place at once. The new pane fades in, and the closed pane fades out, over ${ms(REDUCED_FADE)}, where they are.`,
    build:
      'Split: findEnterFromBox returns a box of no width at the split side’s edge instead of the whole source; the FLIP and the transition stay. Close: LeaveAnim already holds the close open for the pane left to grow; it would also draw the closed pane’s last frame as a plain copy that transitions to the edge, then drop it.',
    now: listed(S.SPLIT_NOW),
    proposed: listed(S.SPLIT_PROPOSED),
    Demo: () => (
      <ScenePair
        id="proposal-split"
        name="Split and close"
        fixture={PANES}
        show="side-by-side"
        states={SPLIT_STATES}
        now={S.SPLIT_NOW}
        proposed={S.SPLIT_PROPOSED}
      />
    ),
  },
  {
    id: 'proposal-swap',
    name: 'Swap, and a dragged pane dropped',
    rows: [
      {
        motion: 'Swap, drop',
        now: 'the boxes trade places at once',
        proposed: `both glide to their new place, ${ms(S.SWAP_PROPOSED[0].timing)}`,
        why: 'you see where each went',
      },
    ],
    cost: 'medium',
    files: 'machines/app/actions/layout/modelUpdate.ts, styles/pane-layout.css',
    today:
      'Swapping two panes, by a key or by dropping a dragged pane on another, moves them in one frame. Two panes of the same size and the same prompt look the same before and after, so the swap can look as if nothing happened, or the eye loses which pane is which.',
    change:
      'Both panes glide to their new place on the resize clock, the focused one above. A drop starts from where the dragged pane was let go, so the pane lands instead of jumping back first.',
    reduced: 'The boxes trade places at once, as today.',
    build:
      'A box permutation sets suppressLayoutTransition today; it would leave the geometry transition on for a swap. A drop would start its FLIP from the dragged pane’s last drawn box.',
    now: listed(S.SWAP_NOW),
    proposed: listed(S.SWAP_PROPOSED),
    Demo: () => (
      <ScenePair
        id="proposal-swap"
        name="Swap"
        fixture={MOVES}
        show="two"
        states={SWAP_STATES}
        now={S.SWAP_NOW}
        proposed={S.SWAP_PROPOSED}
      />
    ),
  },
  {
    id: 'proposal-float',
    name: 'Float opens and closes',
    rows: [
      {
        motion: 'Float appears, closes',
        now: `unfolds from ${FLOAT_HIDDEN.scaleY * 100}% of its height, ${ms(S.FLOAT_NOW[0].timing)}; closes at once`,
        proposed: `fades from ${FLOAT_SCALE} of its size, ${ms(S.FLOAT_PROPOSED[0].timing)}; closes in ${ms(S.FLOAT_PROPOSED[1].timing)}`,
        why: 'text not squashed; no pop',
      },
    ],
    cost: 'medium',
    files: 'components/FloatPane.css, components/FloatPane.tsx',
    today: `A float unfolds from ${FLOAT_HIDDEN.scaleY * 100}% of its height only, so for its first frames its text is squashed, shorter than it is wide. Closed, it is gone in one frame. A drawer does the same: it slides in, and vanishes.`,
    change: `The float fades in from ${FLOAT_SCALE} of its size, the same both ways, on the pane curve, so its text keeps its shape. Closed, it fades out to the same size in ${ms(S.FLOAT_PROPOSED[1].timing)}, speeding up as it goes: it leaves faster than it came. A drawer would slide back out to its edge on the same timing.`,
    reduced: `The float fades in and out over ${ms(REDUCED_FADE)}, with no scale.`,
    build:
      'float-appear scales both axes. FloatPane keeps the float mounted with a leaving class until its animationend, then unmounts it.',
    now: listed(S.FLOAT_NOW),
    proposed: listed(S.FLOAT_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-float"
        name="Float"
        stage={{ kind: 'desk', scene: FLOAT_SCENE }}
        now={S.FLOAT_NOW}
        proposed={S.FLOAT_PROPOSED}
      />
    ),
  },
  ...FLOAT_QUEUE_PROPOSALS,
  ...GROUP_PROPOSALS,
  ...STACK_PROPOSALS,
];
