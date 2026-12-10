/**
 * A float minimized to the queue at its tab's bottom edge and brought back,
 * in the motion list (`motionList.tsx`). In the app the float's minimize
 * button sends `MINIMIZE_FLOAT` (`@tmuxy-float-minimized` on its window):
 * the float shrinks into its pill in the queue (`FloatQueue.tsx`), and a
 * click on the pill grows it back out (`floatQueueSteps.ts`).
 */

import { FLOAT_SCENE, type DeskStage } from './mockStages';
import { TERMINAL_GLYPH } from './mockGlyphs';
import { pieceDemo, type DemoEntry, type MotionEntry, type Step } from './motionEntry';
import { FLOAT_PARK, FLOAT_RESTORE } from './motionReference';
import { MINIMIZE_STEPS, placePointer } from './floatQueueSteps';

const TITLE = FLOAT_SCENE.floats[0].title;

/** The app's pill (`.float-queue-pill`): the pane's face and title, a ✕, and its cue's ring. */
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
  'float-minimize, float-restore (components/FloatPane.css), pill-cue (components/FloatQueue.css); MINIMIZE_FLOAT (machines/app/actions/groupsAndFloats.ts)';

const MINIMIZE: MotionEntry = {
  id: 'float-minimize',
  name: 'Float minimizes',
  area: 'Floats and drawers',
  when: 'The minimize button in a float’s header is pressed: the float shrinks into a pill at the right end of its tab’s bottom edge, and the pill’s ring lights once. Its pane keeps running. Used to keep a dev server or a log tail one click away without covering the panes.',
  source: SOURCE,
  timing: FLOAT_PARK,
  checked: 'app',
};

const RESTORE: MotionEntry = {
  id: 'float-restore',
  name: 'Float restores',
  area: 'Floats and drawers',
  when: 'A minimized float’s pill is clicked: the pill goes, and the float grows back out of it to its place, with the keyboard.',
  source: SOURCE,
  timing: FLOAT_RESTORE,
  checked: 'app',
};

/** Steps named after the motions of the list they play. */
const playing = (steps: Step<HTMLElement>[]): Step<HTMLElement>[] =>
  steps.map((step, i) => ({ ...step, motion: [MINIMIZE.id, RESTORE.id][i] }));

export const FLOAT_QUEUE_DEMOS: DemoEntry[] = [
  pieceDemo({
    id: 'float-minimize',
    name: 'Minimize a float, and restore it',
    motions: [MINIMIZE, RESTORE],
    steps: playing(MINIMIZE_STEPS),
    stage: STAGE,
    place: placePointer,
  }),
];
