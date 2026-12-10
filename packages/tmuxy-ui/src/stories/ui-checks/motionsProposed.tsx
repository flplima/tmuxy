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
import zoom from '../fixtures/gen/ui-check-zoom.json';
import { DESK_LEFT, FLOAT_SCENE, placeWash, WASH_STAGE } from './mockStages';
import { listed, type StepInfo } from './motionEntry';
import { PiecePair, ScenePair } from './ProposalPair';
import * as S from './proposalSteps';
import { FLOAT_HIDDEN } from './motionReference';
import { COPY_FLASH_ON_MS, FLOAT_SCALE, REDUCED_FADE, ZOOM_OTHERS_SCALE } from './motionProposals';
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
const ZOOM = asFixture(zoom);
const SPLIT_STATES = ['one', 'side-by-side'];
const ZOOM_STATES = ['two', 'zoomed'];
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
    id: 'proposal-zoom',
    name: 'Zoom in and out',
    rows: [
      {
        motion: 'Zoom in, zoom out',
        now: `the other panes fold into the grid's centre at 0.4, ${ms(S.ZOOM_NOW[0].timing)}`,
        proposed: `they fade where they are, ${ms(S.ZOOM_PROPOSED[0].timing)}`,
        why: 'no crossing paths',
      },
    ],
    cost: 'small',
    files: 'components/AnimatedPaneWrapper.tsx, styles.css, styles/pane-layout.css',
    today:
      'The zoomed pane grows toward the grid’s far edges while the others travel the other way, into the grid’s centre, and shrink to 0.4. The two motions cross, and the pane that folds runs under the one that grows. On zoom out the others fly back out of the centre, from a place they never were.',
    change: `The zoomed pane grows as today, above the others. The others stay where they are: they fade and settle a little, to ${ZOOM_OTHERS_SCALE} about their own centre, quicker than the zoom, so they are gone before it covers them. On zoom out they come back where they were, once the zoomed pane has begun to give room.`,
    reduced: `The zoomed pane takes its box at once; the others fade out and in over ${ms(REDUCED_FADE)}.`,
    build: `collapseTransform drops its translate and keeps a scale about the pane’s own centre; --zoom-collapse-scale becomes ${ZOOM_OTHERS_SCALE}. The fade gets its own shorter duration, and a transition-delay on .pane-zoom-expanding.`,
    now: listed(S.ZOOM_NOW),
    proposed: listed(S.ZOOM_PROPOSED),
    Demo: () => (
      <ScenePair
        id="proposal-zoom"
        name="Zoom in and out"
        fixture={ZOOM}
        show="zoomed"
        states={ZOOM_STATES}
        now={S.ZOOM_NOW}
        proposed={S.ZOOM_PROPOSED}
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
  {
    id: 'proposal-focus',
    name: 'Focus moves between panes',
    rows: [
      {
        motion: 'Focus cue',
        now: `text fades ${ms(S.FOCUS_NOW[0].timing)}; outline and header switch at once`,
        proposed: `all three fade on one ${ms(S.FOCUS_PROPOSED[0].timing)} clock`,
        why: 'one cue, one clock',
      },
    ],
    cost: 'small',
    files: 'styles/pane-layout.css, styles/pane-header.css',
    today: `The text dims and brightens over ${ms(S.FOCUS_NOW[0].timing)}, but the outline and the header’s colour switch in the first frame. For that time the pane with the outline still has dim text, and the pane without it still has bright text.`,
    change: `The outline and the header fade with the text, on the same ${ms(S.FOCUS_PROPOSED[0].timing)}. It stays as quick as today, and the three parts of the cue agree on every frame.`,
    reduced: 'The same: it is a change of colour in place, which reduced motion keeps.',
    build:
      'The outline and the header ground take a colour transition on --transition-active, or the outline is a ring of its own whose opacity fades on the compositor.',
    now: listed(S.FOCUS_NOW),
    proposed: listed(S.FOCUS_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-focus"
        name="Focus"
        stage={{ kind: 'desk', layers: [DESK_LEFT] }}
        now={S.FOCUS_NOW}
        proposed={S.FOCUS_PROPOSED}
      />
    ),
  },
  {
    id: 'proposal-copy-flash',
    name: 'Copy flash',
    rows: [
      {
        motion: 'Copy flash',
        now: `two blinks in ${ms(S.COPY_NOW[0].timing)}`,
        proposed: `one flash, on at once for ${COPY_FLASH_ON_MS}ms`,
        why: 'feedback on the first frame',
      },
    ],
    cost: 'small',
    files: 'styles/pane-layout.css',
    today: `The copied text’s wash blinks twice in ${ms(S.COPY_NOW[0].timing)}, and the first blink comes a quarter of the way in, so for the first frames nothing says the copy happened. Two blinks also read as a warning more than as a done.`,
    change: `One flash: the wash is on from the first frame, holds ${COPY_FLASH_ON_MS}ms, and goes. It keeps today’s ${ms(S.COPY_NOW[0].timing)} clock, so copy mode still closes when the flash ends.`,
    reduced:
      'The same: a wash in place, with no movement. With animations off it stays a steady highlight for the same time, as today.',
    build:
      'The copy-flash keyframes become one step: on at 0%, off from two thirds. COPY_FLASH_MS and the copy mode timer stay at 450ms.',
    now: listed(S.COPY_NOW),
    proposed: listed(S.COPY_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-copy-flash"
        name="Copy flash"
        stage={WASH_STAGE}
        place={placeWash}
        now={S.COPY_NOW}
        proposed={S.COPY_PROPOSED}
      />
    ),
  },
  ...GROUP_PROPOSALS,
  ...STACK_PROPOSALS,
];
