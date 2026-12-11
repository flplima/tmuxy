/**
 * The pane stack proposals (`MotionProposals.tsx`): what each stack change
 * does in the app today, what the mock does, and the pair of demos, both on
 * the fixed fold area the app draws (`motionsStack.tsx`).
 */

import { listed, type Step } from './motionEntry';
import { PiecePair } from './ProposalPair';
import type { Proposal } from './motionsProposed';
import {
  GROUP_CUE,
  GROUP_GHOST_OPACITY,
  PANE_FADE_IN,
  REDUCED_FADE,
  PANE_ENTER,
  PANE_LEAVE,
  PANE_LEAVE_FADE,
  PANE_SIZE,
  POINTER_WAITS,
} from './motionReference';
import { STACK_JOIN, STACK_LEAVE } from './motionSpecs';
import { PLACES, STAGES } from './motionsStack';
import * as S from './stackDemoSteps';

const ms = (t: { duration: number }) => `${t.duration}ms`;
const DWELL = `${POINTER_WAITS.swapDwell}ms`;
const LAYOUT = 'components/PaneLayout.tsx, components/PaneLayoutMorph.ts, styles/pane-layout.css';
const DRAGS = 'machines/drag/dragMachine.ts, machines/drag/groupDrop.ts';
const CORE = 'tmuxy-core layout.rs';

type Key = 'add' | 'remove';

/** The pair of demos for `key`: today's stage and steps beside the mock's. */
const pair =
  (key: Key, id: string, name: string, now: Step<HTMLElement>[], proposed: Step<HTMLElement>[]) =>
  () => (
    <PiecePair
      id={id}
      name={name}
      stage={STAGES[key].proposed}
      nowStage={STAGES[key].now}
      place={PLACES[key]}
      now={now}
      proposed={proposed}
    />
  );

export const STACK_PROPOSALS: Proposal[] = [
  {
    id: 'proposal-stack-add',
    name: 'Add a row to a stack, and close it',
    rows: [
      {
        motion: 'Row added to a stack',
        now: `the new row grows from the bottom edge, ${ms(PANE_ENTER)}; the open row loses two rows for each row folded`,
        proposed: `opens out of the bottom edge, ${ms(PANE_ENTER)}; the open row folds into the nearest card; the open row keeps its rows`,
        why: 'the new row is where you look, and the open row keeps its size',
      },
      {
        motion: 'Row closed in a stack',
        now: `folds to the bottom edge and fades, ${ms(PANE_LEAVE)}; the row above grows`,
        proposed: `folds to the bottom edge and fades, ${ms(PANE_LEAVE)}; the nearest card opens`,
        why: 'you see what closed',
      },
    ],
    cost: 'large',
    files: LAYOUT,
    today:
      'The key runs `stack new`: tmux splits a full-width row off the bottom (`split-window -v -f`) and gives it the keyboard, and tmuxy-core folds every other row to its header. The new row grows from its edge on the pane clock and the row that was open folds into the fold area on the resize clock; the open row keeps the tab’s rows minus two. `prefix x` closes the new row: it folds to the bottom edge and fades as the row above grows.',
    change: `The new row opens out of the bottom edge in ${ms(PANE_ENTER)}, fading in over ${ms(PANE_FADE_IN)}, while the row that was open folds into the nearest card and the cards behind it step back, narrower and fainter. A close runs it back in ${ms(PANE_LEAVE)}, faster than it came: the row folds to the bottom edge, fading out over ${ms(PANE_LEAVE_FADE)}, and the nearest card opens.`,
    reduced: `The boxes land at once; the new row fades in, and a closed one fades out, over ${ms(REDUCED_FADE)}, in place.`,
    build:
      'The split’s FLIP takes its from-box from the bottom edge. A card’s step back (how far it stands in, how faint it is) is already a CSS variable on the pane; transitioned, it moves with the box.',
    now: listed(S.ADD_NOW),
    proposed: listed(S.ADD_PROPOSED),
    Demo: pair('add', 'proposal-stack-add', 'Stack add', S.ADD_NOW, S.ADD_PROPOSED),
  },
  {
    id: 'proposal-stack-leave',
    name: 'Drag a row out of a stack, and back, with Shift held',
    rows: [
      {
        motion: 'Row leaves a stack',
        now: `no drop makes a split; resting ${DWELL} on the open row swaps the two, and the stack folds again, ${ms(PANE_SIZE)}`,
        proposed: `Shift drag; a ghost pane shows the half; it opens out of its card into it, ${ms(STACK_LEAVE)}`,
        why: 'a row can leave the stack without unstacking the tab',
      },
      {
        motion: 'Pane joins a stack',
        now: 'no drop joins a stack; resting on a row swaps the two',
        proposed: `Shift drag into the fold area; a ghost card shows where; it folds into it, ${ms(STACK_JOIN)}`,
        why: 'you see where it lands before you let go',
      },
    ],
    cost: 'large',
    files: `${DRAGS}, ${LAYOUT}; ${CORE}`,
    today: `A row leaves a stack only when the whole tab is unstacked. Dragged onto the open row, a folded row swaps with it once the pointer rests for ${DWELL} (\`swap-pane -d\`). The keyboard stays on the open pane, which is now in the dragged row’s place, so the stack folds again around it on the resize clock and the dragged row ends up folded below it. No drop makes a split beside the open row, and none puts a pane into a stack.`,
    change: `With Shift held, a folded card dragged onto the open row is about leaving the stack. A ghost of the pane, its header too, shows the half the split gives it, in the group ghosts’ look (a dashed edge and a faint accent fill, at ${GROUP_GHOST_OPACITY}, in ${ms(GROUP_CUE)}); the card is faint while it is carried. On release it opens out of its card into the ghost’s box (${ms(STACK_LEAVE)}), the open pane gives up that half, and the cards left close up in the two rows. Dragged back into the fold area with Shift, a ghost card shows where it lands; on release it folds into that card (${ms(STACK_JOIN)}) and the cards make room. Without Shift a drag swaps as today.`,
    reduced: `The boxes land at once; the row leaving fades in in its half, and the one joining fades in as a card, over ${ms(REDUCED_FADE)}. The ghosts appear and go at once.`,
    build:
      'The drag machine reads Shift as it does for groups. Over the open row it hit-tests the half under the pointer (`sideOf`), and the drop runs `join-pane -h` (or `-v`) into the open row. Over the fold area it finds the slot between two cards, and the drop runs `join-pane -v -f` and the move of the next proposal. PaneLayoutMorph treats a leave as a split whose from-box is the card, and a join as a close whose pane leaves toward its card.',
    now: listed(S.REMOVE_NOW),
    proposed: listed(S.REMOVE_PROPOSED),
    Demo: pair('remove', 'proposal-stack-leave', 'Stack leave', S.REMOVE_NOW, S.REMOVE_PROPOSED),
  },
];
