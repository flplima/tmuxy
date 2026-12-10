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
const SPLIT_STATES = ['one', 'side-by-side'];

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
  ...STACK_PROPOSALS,
];
