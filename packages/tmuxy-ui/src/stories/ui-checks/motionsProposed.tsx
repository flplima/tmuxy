/**
 * Proposed motions: what each changes, why, how the app would do it, and its
 * pair of demos, the app's motion today on the left and the mock's (the
 * proposal) on the right, over the same scene at the same size, starting their passes
 * together (`ProposalPair.tsx`). Every other mock of these motions plays the
 * proposal too. Shown on the `Every motion` page by `MotionProposals.tsx`.
 */

import type { ReactNode } from 'react';
import type { StepInfo } from './motionEntry';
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

export const PROPOSALS: Proposal[] = [...STACK_PROPOSALS];
