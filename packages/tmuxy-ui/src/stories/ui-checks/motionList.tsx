/**
 * Every motion the app makes, written down once: its name, when it happens,
 * the rule it comes from, its timing (`motionReference.ts`, the constants the
 * motion checks use) and whether a check holds the app to it. Each is played
 * in a demo by anime.js over plain mock pieces, as a cycle that comes back to
 * where it began: no app component, no state machine. The motion docs page
 * (`Motion.mdx`) shows the demos through `MotionCatalogue.tsx`; a story holds
 * every demo to its timings and to its cycle.
 *
 * The list was made from the app's code: every `transition`, `animation`,
 * `@keyframes`, timed class and JS glide under `src/` (stories and tests
 * aside), each one placed here or named among the moves that do not animate.
 */

import type { DemoEntry, MotionEntry } from './motionEntry';
import { PANE_DEMOS } from './motionsPanes';
import { LAYOUT_DEMOS } from './motionsLayout';
import { CHROME_DEMOS } from './motionsChrome';
import { TERMINAL_DEMOS } from './motionsTerminal';
import { DRAG_DEMOS } from './motionsDrags';
import { GROUP_DEMOS } from './motionsGroups';
import { STACK_DEMOS } from './motionsStack';
import { FLOAT_QUEUE_DEMOS } from './motionsFloatQueue';

export const DEMOS: DemoEntry[] = [
  ...PANE_DEMOS,
  ...GROUP_DEMOS,
  ...STACK_DEMOS,
  ...LAYOUT_DEMOS,
  ...FLOAT_QUEUE_DEMOS,
  ...DRAG_DEMOS,
  ...CHROME_DEMOS,
  ...TERMINAL_DEMOS,
];

/** One row per motion, in the order of the demos that play them. */
export const MOTIONS: MotionEntry[] = DEMOS.flatMap((d) => d.motions);
