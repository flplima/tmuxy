/**
 * Pane groups in the motion list (`motionList.tsx`): panes kept in one
 * place, drawn as tabs in its header, one shown at a time. A member's tab
 * click switches the one shown, which fades in; a Shift drag joins a pane to
 * a group from anywhere on it, folding into its new tab, and takes a member
 * out, opening out of its tab (`groupSteps.ts`, components/paneGroupMotion.ts).
 */

import type { ReactNode } from 'react';
import { asFixture } from '../fixtures/FixtureAdapter';
import moves from '../fixtures/gen/ui-check-moves.json';
import { DESK, type DeskStage } from './mockStages';
import { sceneFromFixture } from './mockScene';
import { pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { GROUP_GHOST_OPACITY, GROUP_JOIN, GROUP_LEAVE, GROUP_SWITCH } from './motionReference';
import { TERMINAL_GLYPH } from './mockGlyphs';
import './groupGhost.css';
import type { MockScene } from './UiMock';
import { GROUP_DRAG, GROUP_SWITCH_STEPS, placeGroup, placeSwitch } from './groupSteps';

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

/** A header's icon and title, as a tab of a group's header draws them. */
const tabFace = (title: string) => (
  <>
    <span className="uim-icon">
      <span className="uim-icon-glyph">{TERMINAL_GLYPH}</span>
    </span>
    <span className="uim-tab-title">
      <span className="uim-title">{title}</span>
    </span>
  </>
);

const ghostLook = { opacity: GROUP_GHOST_OPACITY };

/**
 * The proposed join ghost, over `make`'s header: the header split in two
 * halves, `make`'s own tab and the ghost of the tab `git` would become.
 */
const joinGhost = (
  <div className="uim-head uim-ghost-head">
    <span className="uim-share">{tabFace('make')}</span>
    <span className="uim-share uim-ghost-cue" data-ghost-tab="git" style={ghostLook}>
      {tabFace('git')}
    </span>
  </div>
);

/** The proposed leave ghost, on the half `git` would take: the pane, its header and all. */
const leaveGhost = (
  <div className="uim-ghost-cue uim-fill" style={ghostLook}>
    <div className="uim-head">{tabFace('git')}</div>
  </div>
);

/**
 * The two panes, the group they make as a layer over them, and the drag's
 * cues: the lit target, the ghosts (the tab a join makes in the target's
 * header, the pane a leave puts in its half), and the chip under the pointer.
 */
const DRAG_STAGE: DeskStage = {
  kind: 'desk',
  scene: TWO,
  layers: [GROUPED],
  body: (
    <>
      {piece('cue', <div className="uim-join-cue uim-fill" />)}
      {piece('join-ghost', joinGhost)}
      {piece('leave-ghost', leaveGhost)}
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

const MOTION = 'components/paneGroupMotion.ts';
const DRAGS =
  'machines/drag/groupDrop.ts, machines/drag/dragMachine.ts, components/GroupDragCues.tsx';

const SWITCH: MotionEntry = {
  id: 'group-switch',
  name: 'Group member switch',
  area: 'Pane groups',
  when: 'A tab in a pane group’s header is clicked: the group shows that member, its text and its tab cross fading; in the active pane only the shown member’s tab has the active header’s ground. Used to keep panes that belong together (a build and its log) in one place, one at a time.',
  source: `--transition-group-switch (styles.css); group-switch-in (styles/pane-layout.css); ${MOTION}`,
  timing: GROUP_SWITCH,
  checked: 'app',
};

const JOIN: MotionEntry = {
  id: 'group-join',
  name: 'Join a group by a Shift drag',
  area: 'Pane groups',
  when: 'Shift held, a pane is dragged anywhere onto another: that pane lights and its header splits, a ghost of the tab the dragged pane would become beside its own. On release the dragged one folds into that tab, joining its group (or making one with it) while it takes the room. Dragged away without a drop, the ghost goes and the header is whole again.',
  source: `${DRAGS} (pane-group join); .pane-group-joining (styles/pane-layout.css), ${MOTION}`,
  timing: GROUP_JOIN,
  checked: 'app',
};

const LEAVE: MotionEntry = {
  id: 'group-leave',
  name: 'Leave a group by a Shift drag',
  area: 'Pane groups',
  when: 'Shift held, a member’s tab is dragged out onto a pane: a ghost of the pane, its header too, shows the half the split gives it, and the group stays as it is. On release it opens out of its tab into the ghost’s box, a pane of its own, while the pane it lands beside makes room.',
  source: `${DRAGS} (pane-group leave); .pane-group-leaving (styles/pane-layout.css), ${MOTION}`,
  timing: GROUP_LEAVE,
  checked: 'app',
};

/** Steps named after the motions of the list they play. */
const playing = <S,>(steps: Step<S>[], motions: string[]): Step<S>[] =>
  steps.map((step, i) => (motions[i] ? { ...step, motion: motions[i] } : step));

export const GROUP_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'group-switch',
    name: 'Switch a group’s member',
    motions: [SWITCH],
    steps: playing(GROUP_SWITCH_STEPS, ['group-switch']),
    stage: SWITCH_STAGE,
    place: placeSwitch,
  }),
  pieceDemo({
    id: 'group-drag',
    name: 'Shift-drag into a group, and out',
    motions: [JOIN, LEAVE],
    steps: playing(GROUP_DRAG, ['group-join', 'group-leave']),
    stage: DRAG_STAGE,
    place: placeGroup,
  }),
];
