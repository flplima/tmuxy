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
import { listed, type StepInfo } from './motionEntry';
import { ScenePair } from './ProposalPair';
import * as S from './proposalSteps';
import { REDUCED_FADE } from './motionReference';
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
    name: 'Close',
    rows: [
      {
        motion: 'Close',
        now: `gone at once; the pane left grows, ${ms(S.SPLIT_NOW[1].timing)}`,
        proposed: `folds to its outer edge and fades, ${ms(S.SPLIT_PROPOSED[1].timing)}`,
        why: 'nothing pops; exits shorter',
      },
    ],
    cost: 'medium',
    files: 'components/PaneLayoutMorph.ts',
    today:
      'A split’s new pane opens out of the split side’s edge, but a closed pane is gone in the first frame, and the pane left grows into an empty hole.',
    change:
      'A closed pane runs the split back: it folds to its outer edge as the pane left takes its room, a little faster, and fades before it is a sliver.',
    reduced: `The boxes take their place at once. The closed pane fades out over ${ms(REDUCED_FADE)}, where it is.`,
    build:
      'LeaveAnim already holds the close open for the pane left to grow; it would also draw the closed pane’s last frame as a plain copy that transitions to the edge, then drop it.',
    now: listed(S.SPLIT_NOW),
    proposed: listed(S.SPLIT_PROPOSED),
    Demo: () => (
      <ScenePair
        id="proposal-split"
        name="Split, then close"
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
  ...STACK_PROPOSALS,
];
