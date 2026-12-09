/**
 * A float minimized to the queue at its tab's bottom edge and brought back,
 * in the motion list (`motionList.tsx`) and among the proposals
 * (`MotionProposals.tsx`). In the app the float's minimize button sends
 * `MINIMIZE_FLOAT` (`@tmuxy-float-minimized` on its window): the float is
 * unmounted at once and a pill takes its place in the queue
 * (`FloatQueue.tsx`); a click on the pill brings it back, and it mounts again
 * with the float's own `float-appear`, in place. The mocks play a proposal
 * (`motionProposals.ts`, `floatQueueSteps.ts`): the float shrinks into its
 * pill and grows back out of it.
 */

import { FLOAT_SCENE, type DeskStage } from './mockStages';
import { TERMINAL_GLYPH } from './mockGlyphs';
import { listed, pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { AT_ONCE, FLOAT_APPEAR, FLOAT_HIDDEN } from './motionReference';
import {
  FLOAT_MINIMIZE,
  FLOAT_PARK,
  FLOAT_RESTORE,
  FLOAT_RESTORE_FADE,
  PILL_CUE,
  REDUCED_FADE,
} from './motionProposals';
import { PiecePair } from './ProposalPair';
import type { Proposal } from './motionsProposed';
import { MINIMIZE_NOW, MINIMIZE_PROPOSED, placePointer } from './floatQueueSteps';

const TITLE = FLOAT_SCENE.floats[0].title;

/** The app's pill (`.float-queue-pill`): the pane's face and title, a ✕, and the proposed cue's ring. */
const PILL = (
  <div className="uim-piece uim-pill" data-part="pill" style={{ opacity: 0 }}>
    <span className="uim-pill-part" data-part="pill-restore">
      <span className="uim-pill-icon">{TERMINAL_GLYPH}</span>
      {TITLE}
    </span>
    <span className="uim-pill-part uim-pill-close">✕</span>
    <span className="uim-pill-cue" data-part="pill-cue" style={{ opacity: 0 }} />
  </div>
);

/** The recorded float over its pane, the pill where the app parks it, and the pointer. */
const STAGE: DeskStage = { kind: 'desk', scene: FLOAT_SCENE, body: PILL, pointer: 'arrow' };

const SOURCE =
  'components/FloatPane.tsx, components/FloatQueue.tsx, components/FloatQueue.css; MINIMIZE_FLOAT (machines/app/actions/groupsAndFloats.ts)';

const unfolds = `unfolds in place from ${FLOAT_HIDDEN.scaleY * 100}% of its height, as when it opens`;

const MINIMIZE: MotionEntry = {
  id: 'float-minimize',
  name: 'Float minimizes',
  area: 'Floats and drawers',
  when: 'The minimize button in a float’s header is pressed: the float shrinks into a pill at the right end of its tab’s bottom edge, and the pill’s ring lights once. Its pane keeps running. Used to keep a dev server or a log tail one click away without covering the panes.',
  source: SOURCE,
  timing: FLOAT_PARK,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-float-minimize',
    today: 'the float is gone and its pill there in one frame',
    app: AT_ONCE,
  },
};

const RESTORE: MotionEntry = {
  id: 'float-restore',
  name: 'Float restores',
  area: 'Floats and drawers',
  when: 'A minimized float’s pill is clicked: the pill goes, and the float grows back out of it to its place, with the keyboard.',
  source: SOURCE,
  timing: FLOAT_RESTORE,
  checked: 'documented',
  ahead: {
    proposal: 'proposal-float-minimize',
    today: `the pill goes; the float ${unfolds}`,
    app: FLOAT_APPEAR,
  },
};

/** Steps named after the motions of the list they play. */
const playing = (steps: Step<HTMLElement>[]): Step<HTMLElement>[] =>
  steps.map((step, i) => ({ ...step, motion: [MINIMIZE.id, RESTORE.id][i] }));

export const FLOAT_QUEUE_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'float-minimize',
    name: 'Minimize a float, and restore it',
    motions: [MINIMIZE, RESTORE],
    steps: playing(MINIMIZE_PROPOSED),
    stage: STAGE,
    place: placePointer,
  }),
];

const ms = (t: { duration: number }) => `${t.duration}ms`;

export const FLOAT_QUEUE_PROPOSALS: Proposal[] = [
  {
    id: 'proposal-float-minimize',
    name: 'Minimize a float, and restore it',
    rows: [
      {
        motion: 'Float minimizes',
        now: 'gone at once; its pill there at once',
        proposed: `shrinks into its pill, ${ms(FLOAT_MINIMIZE)}; the pill’s ring fades, ${ms(PILL_CUE)}`,
        why: 'you see where it went',
      },
      {
        motion: 'Float restores',
        now: `the pill goes; the float unfolds in place, ${ms(FLOAT_APPEAR)}`,
        proposed: `grows back out of the pill, ${ms(FLOAT_RESTORE)}`,
        why: 'you see where it came from',
      },
    ],
    cost: 'medium',
    files: 'components/FloatPane.tsx, components/FloatPane.css, components/FloatQueue.tsx',
    today: `The minimize button takes the float off the screen in one frame, and its pill shows up in the queue at the right end of the tab’s bottom edge in the same frame, far from where the float was. Nothing links the two, so the float looks closed, not put away. A click on the pill brings the float back, and it ${unfolds} (${ms(FLOAT_APPEAR)}): the same entrance as a new float, nowhere near the pill.`,
    change: `The float shrinks toward its pill and fades, landing on the pill’s box in ${ms(FLOAT_MINIMIZE)}, speeding up as it goes, like a close. Once it lands, the pill’s accent ring fades out over ${ms(PILL_CUE)}: one quiet cue for where it went. A click on the pill runs the same path back in ${ms(FLOAT_RESTORE)} on the pane curve, fading in over ${ms(FLOAT_RESTORE_FADE)}: it leaves faster than it comes back, as a float that closes does.`,
    reduced: `The float fades out and the pill fades in, in place, over ${ms(REDUCED_FADE)}; back, the same the other way. No movement, and no ring on the pill.`,
    build:
      'FloatPane keeps a float that is being minimized mounted, inert and hidden from the keyboard, until its animationend. The float’s box and the pill’s box are read with getBoundingClientRect once the pill is drawn; their difference sets a translate and a scale per axis on the float. Restore starts from the pill’s box. A restore pressed mid-minimize turns back from the box the float is drawn at, not from the pill.',
    now: listed(MINIMIZE_NOW),
    proposed: listed(MINIMIZE_PROPOSED),
    Demo: () => (
      <PiecePair
        id="proposal-float-minimize"
        name="Float minimize"
        stage={STAGE}
        place={placePointer}
        now={MINIMIZE_NOW}
        proposed={MINIMIZE_PROPOSED}
      />
    ),
  },
];
