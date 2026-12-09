/**
 * Pane groups in the motion list (`motionList.tsx`) and among the proposals
 * (`MotionProposals.tsx`): panes kept in one place, drawn as tabs in its
 * header, one shown at a time. In the app a member's tab click, a drop on a
 * header (`pane-group join`) and a member's tab dragged out
 * (`pane-group leave`) change the group, and none of it animates beyond the
 * pane clock. The mocks play proposals (`motionProposals.ts`, `groupSteps.ts`):
 * a cross fade between members, and Shift drags, a new action, to join a group
 * from anywhere on a pane and to leave one, each pane folding into its tab
 * and opening out of it.
 */

import type { ReactNode } from 'react';
import { asFixture } from '../fixtures/FixtureAdapter';
import moves from '../fixtures/gen/ui-check-moves.json';
import { DESK, type DeskStage } from './mockStages';
import { sceneFromFixture } from './mockScene';
import { listed, pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { AT_ONCE, PANE_ENTER } from './motionReference';
import { GROUP_CUE, GROUP_JOIN, GROUP_LEAVE, GROUP_SWITCH } from './motionProposals';
import { PiecePair } from './ProposalPair';
import type { MockScene } from './UiMock';
import type { Proposal } from './motionsProposed';
import {
  GROUP_DRAG_NOW,
  GROUP_DRAG_PROPOSED,
  GROUP_SWITCH_NOW,
  GROUP_SWITCH_PROPOSED,
  placeGroup,
  placeSwitch,
} from './groupSteps';

const TITLES = ['make', 'git'];

/** The desktop scene, its two panes named by what they run. */
const TWO: MockScene = { ...DESK, panes: DESK.panes.map((p, i) => ({ ...p, title: TITLES[i] })) };

const [make, git] = TWO.panes;
const one = sceneFromFixture(asFixture(moves), 'one');

/** `git` joined to `make`'s group: one pane the size of both, `make` shown, its header shared out. */
const GROUPED: MockScene = {
  ...TWO,
  tree: one.tree,
  panes: [
    {
      ...one.panes[0],
      title: 'make',
      rows: make.rows,
      active: true,
      cursor: { x: 2, y: 3, char: ' ' },
      members: TITLES,
      shown: 0,
    },
  ],
};

/** The same group, `git` shown. */
const GROUPED_GIT: MockScene = {
  ...GROUPED,
  panes: [{ ...GROUPED.panes[0], title: 'git', rows: git.rows, cursor: git.cursor, shown: 1 }],
};

/** A piece over the pane area, hidden until a step shows it. */
const piece = (name: string, inner: ReactNode) => (
  <div className="uim-piece" data-part={name} style={{ opacity: 0 }}>
    {inner}
  </div>
);

/**
 * The two panes, the group they make as a layer over them, and the drag's
 * cues: the app's ghost (on the dragged pane, or on the pane it would leave
 * beside) and drop mark, the proposed lit target and landing ghost, and the
 * proposed chip under the pointer.
 */
const DRAG_STAGE: DeskStage = {
  kind: 'desk',
  scene: TWO,
  layers: [GROUPED],
  body: (
    <>
      {piece('ghost', <div className="uim-ghost uim-fill" />)}
      {piece('whole', <div className="uim-ghost uim-fill" />)}
      {piece('cue', <div className="uim-join-cue uim-fill" />)}
      {piece('mark', <div className="uim-drop-mark uim-fill" />)}
    </>
  ),
  over: (
    <div className="uim-piece uim-chip" data-part="chip" style={{ opacity: 0 }}>
      git
    </div>
  ),
  pointer: 'arrow',
};

/** The group showing `make`, and as a layer over it, showing `git`. */
const SWITCH_STAGE: DeskStage = {
  kind: 'desk',
  scene: GROUPED,
  layers: [GROUPED_GIT],
  pointer: 'arrow',
};

const GROUPS =
  'components/PaneHeader.tsx, components/PaneTab.tsx; .pane-tabs-group (styles/pane-header.css)';
const DRAGS = 'machines/drag/groupDrop.ts, machines/drag/dragMachine.ts';

const SWITCH: MotionEntry = {
  id: 'group-switch',
  name: 'Group member switch',
  area: 'Pane groups',
  when: 'A tab in a pane group’s header is clicked: the group shows that member, its text and its tab cross fading; in the active pane only the shown member’s tab has the active header’s ground. Used to keep panes that belong together (a build and its log) in one place, one at a time.',
  source: `${GROUPS}; the GroupSwitch op`,
  timing: GROUP_SWITCH,
  checked: 'documented',
  ahead: { proposal: 'proposal-group-switch', today: 'the shown member changes', app: AT_ONCE },
};

const JOIN: MotionEntry = {
  id: 'group-join',
  name: 'Join a group by a Shift drag',
  area: 'Pane groups',
  when: 'Shift held, a pane is dragged anywhere onto another: that pane lights, and on release the dragged one folds into a tab of its header, joining its group (or making one with it) while it takes the room.',
  source: `${DRAGS} (pane-group join)`,
  timing: GROUP_JOIN,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-group-drag',
    today: 'no Shift: a drop on the header joins; the pane goes at once and the other grows',
    app: PANE_ENTER,
  },
};

const LEAVE: MotionEntry = {
  id: 'group-leave',
  name: 'Leave a group by a Shift drag',
  area: 'Pane groups',
  when: 'Shift held, a member’s tab is dragged out onto a pane: a ghost shows the half it lands in, and on release it opens out of its tab there, a pane of its own, while the pane it lands beside makes room.',
  source: `${DRAGS} (pane-group leave)`,
  timing: GROUP_LEAVE,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-group-drag',
    today: 'no Shift: its tab dragged out; it grows out of the whole pane, as a split does',
    app: PANE_ENTER,
  },
};

/** Steps named after the motions of the list they play. */
const playing = <S,>(steps: Step<S>[], motions: string[]): Step<S>[] =>
  steps.map((step, i) => (motions[i] ? { ...step, motion: motions[i] } : step));

export const GROUP_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'group-switch',
    name: 'Switch a group’s member',
    motions: [SWITCH],
    steps: playing(GROUP_SWITCH_PROPOSED, ['group-switch']),
    stage: SWITCH_STAGE,
    place: placeSwitch,
  }),
  pieceDemo({
    id: 'group-drag',
    name: 'Shift-drag into a group, and out',
    motions: [JOIN, LEAVE],
    steps: playing(GROUP_DRAG_PROPOSED, ['group-join', 'group-leave']),
    stage: DRAG_STAGE,
    place: placeGroup,
  }),
];

const ms = (t: { duration: number }) => `${t.duration}ms`;

export const GROUP_PROPOSALS: Proposal[] = [
  {
    id: 'proposal-group-switch',
    name: 'Switch a group’s member',
    rows: [
      {
        motion: 'Group member switch',
        now: 'the shown member changes at once',
        proposed: `the two cross fade in place, ${ms(GROUP_SWITCH)}`,
        why: 'you see which tab changed what',
      },
    ],
    cost: 'small',
    files: 'components/PaneHeader.tsx, styles/pane-header.css',
    today:
      'A click on a member’s tab swaps the shown pane in one frame (`groupSwitchPaneIds`, and the layout’s transitions are off for it). The text under the header changes all at once, and the only sign of which tab did it is its colour.',
    change: `The member that comes in fades in over the one that goes, in ${ms(GROUP_SWITCH)}, in place: nothing moves, so it stays quick for a keyboard user who cycles through a group. In the mocks the member shown in the active pane has the active header’s ground (the accent made very dark) and the accent text on its tab alone, so the lit tab moves with the click; the other members keep the inactive ground and the muted gray.`,
    reduced: 'The same: a fade in place, which reduced motion keeps.',
    build:
      'The pane being switched in takes a short opacity transition from 0 when its group switch lands; the one leaving is already gone (it is parked in another window), so only the one coming in fades.',
    now: listed(GROUP_SWITCH_NOW),
    proposed: listed(GROUP_SWITCH_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-group-switch"
        name="Group switch"
        stage={SWITCH_STAGE}
        place={placeSwitch}
        now={GROUP_SWITCH_NOW}
        proposed={GROUP_SWITCH_PROPOSED}
      />
    ),
  },
  {
    id: 'proposal-group-drag',
    name: 'Join and leave a group with Shift held',
    rows: [
      {
        motion: 'Join a group',
        now: `drop on the header only; the pane goes at once, the other grows, ${ms(PANE_ENTER)}`,
        proposed: `Shift drag onto any of the pane; it folds into its tab, ${ms(GROUP_JOIN)}`,
        why: 'a big target; you see where it went',
      },
      {
        motion: 'Leave a group',
        now: `its tab dragged out; it grows out of the whole pane, ${ms(PANE_ENTER)}`,
        proposed: `Shift drag; a ghost shows the half; it opens out of its tab, ${ms(GROUP_LEAVE)}`,
        why: 'you see where it lands, and from where',
      },
    ],
    cost: 'large',
    files: `${DRAGS}, components/PaneLayout.tsx, components/PaneLayoutMorph.ts, styles/pane-layout.css`,
    today:
      'A pane joins a group when it is dropped on another pane’s header, a target one row tall: missed by a little, the drop swaps the two panes instead. On release the pane is gone in one frame and the other grows into its room. A member leaves when its tab is dragged out onto a pane: the ghost covers that whole pane, not the half the member lands in, and the member grows out of the whole pane, as a split does today. Nothing follows the pointer: the dragged pane is lifted where it is.',
    change: `With Shift held, a drag is about the group, never a swap. Over any part of another pane, that pane lights (in ${ms(GROUP_CUE)}), and on release the dragged pane folds into its new tab in that pane’s header, fading, while the other takes its room (${ms(GROUP_JOIN)}). A member’s tab dragged out with Shift shows the ghost of the half it will land in, and on release it opens out of its tab to that half (${ms(GROUP_LEAVE)}). A chip with the pane’s title follows the pointer, and a Shift key cap shows while it is held. Without Shift a drag swaps and drops as today.`,
    reduced: `The boxes land at once; the pane joining fades out and the member leaving fades in over ${ms(GROUP_CUE)}, where they are.`,
    build:
      'The drag machine reads the Shift key on its moves: held, it hit-tests whole panes for a join (`groupDropAt` with the pane’s box, not its header row) and the half under the pointer for a leave (`sideOf`), and draws the lit target or the half ghost. PaneLayoutMorph treats a join as a close whose pane leaves toward its new tab’s box, and a leave as a split whose from-box is that tab.',
    now: listed(GROUP_DRAG_NOW),
    proposed: listed(GROUP_DRAG_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-group-drag"
        name="Group drag"
        stage={DRAG_STAGE}
        place={placeGroup}
        now={GROUP_DRAG_NOW}
        proposed={GROUP_DRAG_PROPOSED}
      />
    ),
  },
];
