/**
 * The pane stack proposals (`MotionProposals.tsx`): what each stack change
 * does in the app today, what the mock does, and the pair of demos, today's
 * on a stack as tmux sizes it now and the mock's on the fixed fold area
 * (`motionsStack.tsx`).
 */

import { listed, type Step } from './motionEntry';
import { PiecePair } from './ProposalPair';
import type { Proposal } from './motionsProposed';
import {
  AT_ONCE,
  GROUP_CUE,
  GROUP_GHOST_OPACITY,
  PANE_ENTER,
  PANE_SIZE,
  POINTER_WAITS,
} from './motionReference';
import {
  CLOSE_FADE_OUT,
  CLOSE_FOLD,
  REDUCED_FADE,
  SPLIT_FADE_IN,
  SPLIT_GROW,
  STACK_JOIN,
  STACK_LEAVE,
  STACK_SLIDE,
} from './motionSpecs';
import { PLACES, STAGES } from './motionsStack';
import * as S from './stackDemoSteps';

const ms = (t: { duration: number }) => `${t.duration}ms`;
const DWELL = `${POINTER_WAITS.swapDwell}ms`;
const LAYOUT = 'components/PaneLayout.tsx, components/PaneLayoutMorph.ts, styles/pane-layout.css';
const DRAGS = 'machines/drag/dragMachine.ts, machines/drag/groupDrop.ts';
const CORE = 'tmuxy-core layout.rs';

type Key = keyof typeof STAGES;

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

const REORDER_REDUCED = `The cards land at once; the moved card fades in at its new place over ${ms(REDUCED_FADE)}.`;

export const STACK_PROPOSALS: Proposal[] = [
  {
    id: 'proposal-stack-add',
    name: 'Add a row to a stack, and close it',
    rows: [
      {
        motion: 'Row added to a stack',
        now: `the new row grows from the bottom edge, ${ms(PANE_ENTER)}; the open row loses two rows for each row folded`,
        proposed: `opens out of the bottom edge, ${ms(SPLIT_GROW)}; the open row folds into the nearest card; the open row keeps its rows`,
        why: 'the new row is where you look, and the open row keeps its size',
      },
      {
        motion: 'Row closed in a stack',
        now: `goes at once; the row above grows, ${ms(PANE_ENTER)}`,
        proposed: `folds to the bottom edge and fades, ${ms(CLOSE_FOLD)}; the nearest card opens`,
        why: 'you see what closed',
      },
    ],
    cost: 'large',
    files: `${LAYOUT}; the fold area: ${CORE} and the client's size`,
    today:
      'The key runs `stack new`: tmux splits a full-width row off the bottom (`split-window -v -f`) and gives it the keyboard, and tmuxy-core folds every other row to its header. The new row grows from its edge on the pane clock and the row that was open folds on the resize clock. Each folded row takes two rows of its own, so the open row is two rows shorter for every row added. `prefix x` closes the new row: it is gone in one frame and the row above grows.',
    change: `The open row keeps its rows: the folded rows share the fixed fold area, two rows tall. The new row opens out of the bottom edge in ${ms(SPLIT_GROW)}, fading in over ${ms(SPLIT_FADE_IN)}, while the row that was open folds into the nearest card and the cards behind it step back, narrower and fainter. A close runs it back in ${ms(CLOSE_FOLD)}, faster than it came: the row folds to the bottom edge, fading out over ${ms(CLOSE_FADE_OUT)}, and the nearest card opens.`,
    reduced: `The boxes land at once; the new row fades in, and a closed one fades out, over ${ms(REDUCED_FADE)}, in place.`,
    build:
      'The fold area needs a tmux window taller than the screen (see the stack look above). With it, the layout draws the folded rows from the fold area’s shares instead of tmux’s lines, and the split’s FLIP takes its from-box from the bottom edge. A card’s step back (how far it stands in, how faint it is) becomes a CSS variable on the pane, so it moves with the box.',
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
  {
    id: 'proposal-stack-reorder',
    name: 'Move a card in a stack',
    rows: [
      {
        motion: 'Card moves in a stack',
        now: `resting ${DWELL} on another row swaps the two, ${AT_ONCE.easing}`,
        proposed: `a line shows where it goes; it slides there and the cards between make room, ${ms(STACK_SLIDE)}`,
        why: 'it goes where you drop it, and you see the others move',
      },
    ],
    cost: 'medium',
    files: `${DRAGS}, ${LAYOUT}; ${CORE}`,
    today: `A folded row dragged over another swaps with it once the pointer rests for ${DWELL}, in one frame; the app’s ghost marks where the dragged row now sits. It is a swap, not a move: to bring the top row down three places takes three swaps. In the two-row fold area most cards are thin edges, small targets for a rest.`,
    change: `A folded card dragged among the cards shows a 3px accent line between the two cards it would go between, in ${ms(GROUP_CUE)}; the card is faint while it is carried. On release it slides there and the cards between slide one place over, in ${ms(STACK_SLIDE)}, each taking its new step back. The drop takes the slot nearest the pointer, so a thin edge needs no aim.`,
    reduced: REORDER_REDUCED,
    build:
      'tmux has no command to move a row among the rows of a layout. The drop runs `join-pane -b -v -f` before the target row, which moves the pane, and then the stack’s own relayout. The slide is the layout’s box transition, which is there already; the line is a drag ghost of its own.',
    now: listed(S.REORDER_NOW),
    proposed: listed(S.REORDER_PROPOSED),
    Demo: pair(
      'reorder',
      'proposal-stack-reorder',
      'Stack reorder',
      S.REORDER_NOW,
      S.REORDER_PROPOSED,
    ),
  },
  {
    id: 'proposal-stack-row',
    name: 'Move a split row in a stack',
    rows: [
      {
        motion: 'Split row moves in a stack',
        now: `only the dragged pane swaps, ${AT_ONCE.easing}; the row splits up`,
        proposed: `the row moves as one card, both panes, ${ms(STACK_SLIDE)}`,
        why: 'a split row stays whole',
      },
    ],
    cost: 'large',
    files: `${DRAGS}, ${LAYOUT}; ${CORE}`,
    today: `A row of two panes side by side folds to one line with both headers. Dragging one of them swaps only that pane with the row it rests on, after ${DWELL}, in one frame: the other pane stays, and the row now holds a pane from somewhere else.`,
    change: `The row is one card: its two halves stand in on their outer sides only, with the divider and both titles. Dragged by either half, it lifts as a whole, a line shows where it goes, and on release both halves slide there together in ${ms(STACK_SLIDE)}, landing in the same frame.`,
    reduced: REORDER_REDUCED,
    build:
      'tmux moves a pane, not a split. The row moves by rewriting the window’s layout: the panes are swapped into their new order (`swap-pane`, the row’s two together), then `select-layout` takes the layout string with the first-level rows reordered (layout.rs already parses and writes it). Both must reach tmux before the next layout is drawn, or the row shows split for a frame.',
    now: listed(S.ROW_NOW),
    proposed: listed(S.ROW_PROPOSED),
    Demo: pair('row', 'proposal-stack-row', 'Stack row', S.ROW_NOW, S.ROW_PROPOSED),
  },
];
