/**
 * Every motion the app makes, written down once: its name, when it happens,
 * the rule it comes from, its timing (`motionReference.ts`, the constants the
 * motion checks use) and whether a check holds the app to it. Each has a demo
 * played by anime.js over plain mock pieces: no app component, no state
 * machine. The motion docs page (`Motion.mdx`) shows this list through
 * `MotionCatalogue.tsx`; a story holds every demo to its timing.
 *
 * The list was made from the app's code: every `transition`, `animation`,
 * `@keyframes`, timed class and JS glide under `src/` (stories and tests
 * aside), each one placed here or named among the moves that do not animate.
 */

import type { MotionEntry } from './motionEntry';
import { PANE_MOTIONS } from './motionsPanes';
import { CHROME_MOTIONS } from './motionsChrome';

export const MOTIONS: MotionEntry[] = [...PANE_MOTIONS, ...CHROME_MOTIONS];
