/**
 * Timings for the motions the mocks make and the app does not make yet: the
 * proposals. Every mock of such a motion plays it this way (the `Every
 * motion` demos, the loops beside the app in `UI checks/Motion`), and the
 * `Proposed pane motions` section plays it under the motion as the app makes
 * it today. Kept apart from `motionReference.ts` on purpose: that file is the
 * app's truth, which the motion checks hold the app to; nothing here is
 * compared with the app, and nothing here changes a reference. The one
 * source of these numbers: the page, the demos and the loops read them here.
 */

import { cubicBezier } from 'animejs';
import type { Timing } from './motionReference';

/** The app's pane curve, kept: quick off the mark, a long soft landing. */
const PANE = { easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', ease: cubicBezier(0.2, 0.8, 0.2, 1) };

/** A fade that starts at once and settles. */
const OUT = { easing: 'ease-out', ease: cubicBezier(0, 0, 0.58, 1) };

/** Gathering speed as it goes, for something leaving for good. */
const ACCELERATE = { easing: 'cubic-bezier(0.4, 0, 1, 1)', ease: cubicBezier(0.4, 0, 1, 1) };

/** A split's new pane, opening out of the split side's edge (as today's 180ms). */
export const SPLIT_GROW: Timing = { duration: 180, ...PANE };

/** The new pane's fade in, over the first half of its growth. */
export const SPLIT_FADE_IN: Timing = { duration: 90, ...OUT };

/** A close: the pane folds to its outer edge while the one left grows; shorter than the split. */
export const CLOSE_FOLD: Timing = { duration: 150, ...PANE };

/** The closed pane's fade out, done before it is a sliver. */
export const CLOSE_FADE_OUT: Timing = { duration: 100, ...OUT };

/** The zoomed pane growing to fill the grid and back (as today's 160ms). */
export const ZOOM_GROW: Timing = { duration: 160, ...PANE };

/** The other panes, fading in place as the zoomed one covers them. */
export const ZOOM_OTHERS_OUT: Timing = { duration: 100, ...OUT };

/** The other panes coming back, once the zoomed pane has started to give room. */
export const ZOOM_OTHERS_IN: Timing = { duration: 100, ...OUT };

/** How long after the zoom out starts the other panes begin to come back. */
export const ZOOM_OTHERS_IN_DELAY = 60;

/** How far the other panes shrink in place while they fade, about their own centre. */
export const ZOOM_OTHERS_SCALE = 0.96;

/** Two panes trading places, by a swap or a drop (today: at once). */
export const SWAP_GLIDE: Timing = { duration: 150, ...PANE };

/** A float opening: a fade and an even scale, so its text is never squashed. */
export const FLOAT_OPEN: Timing = { duration: 160, ...PANE };

/** A float closing (today: at once), shorter than it opened. */
export const FLOAT_CLOSE: Timing = { duration: 120, ...ACCELERATE };

/** Where a float opens from and closes to: a whole scale, not only its height. */
export const FLOAT_SCALE = 0.96;

/** The focus cue: the outline and the header fade with the text, on today's 80ms. */
export const FOCUS_CUE: Timing = { duration: 80, ...OUT };

/** The copy flash's clock: today's, so copy mode still closes when the flash ends. */
const COPY_FLASH_CLOCK = 450;

/** How long the copied text's wash shows, from the first frame, in its one flash. */
export const COPY_FLASH_ON_MS = 300;

/**
 * The copy flash (today: two blinks in 450ms): one flash, on at once and off
 * after `COPY_FLASH_ON_MS`, on today's clock.
 */
export const COPY_FLASH_ONCE: Timing = {
  duration: COPY_FLASH_CLOCK,
  easing: `steps(1, end): on at once, off at ${COPY_FLASH_ON_MS}ms`,
  ease: (t) => (t < COPY_FLASH_ON_MS / COPY_FLASH_CLOCK ? 0 : 1),
};

/** Under reduced motion: a fade in place, with no movement, for what appears or goes. */
export const REDUCED_FADE: Timing = { duration: 80, ...OUT };

/*
 * Pane groups. Switching a member and every group change land at once in the
 * app today; the Shift drags are a new action, not in the app at all.
 */

/** Switching the member a group shows: the two cross fade in place (today: at once). */
export const GROUP_SWITCH: Timing = { duration: 120, ...OUT };

/** A pane joining a group: it folds into its new tab in the group's header, on the pane curve. */
export const GROUP_JOIN: Timing = { duration: 180, ...PANE };

/** The joining pane's fade, done before it is the size of a tab. */
export const GROUP_JOIN_FADE: Timing = { duration: 120, ...OUT };

/** A member leaving its group: it opens out of its tab to the half it was dropped on, fading in on `SPLIT_FADE_IN` as a split's new pane does. */
export const GROUP_LEAVE: Timing = { duration: 180, ...PANE };

/** The drop cue (the target lit, or the ghost of where it lands) coming and going under a Shift drag. */
export const GROUP_CUE: Timing = { duration: 100, ...OUT };

/**
 * How strong a Shift drag's ghost is drawn: the tab the dragged pane would
 * become in the target's header (a join), or the pane where the split would
 * put it (a leave). Half, so what is under it still reads.
 */
export const GROUP_GHOST_OPACITY = 0.5;

/*
 * A float minimized to the queue at its tab's bottom edge, and back. Today it
 * is gone at once, and comes back unfolding in place as when it opens.
 */

/** A float shrinking into its pill and fading as it goes: like a close, speeding up, but it travels. */
export const FLOAT_MINIMIZE: Timing = { duration: 140, ...ACCELERATE };

/** The pill's cue once the float has landed in it: its accent ring fading out. */
export const PILL_CUE: Timing = { duration: 100, ...OUT };

/** A minimize as its step plays it: the float's shrink, then the pill's cue. */
export const FLOAT_PARK: Timing = {
  duration: FLOAT_MINIMIZE.duration + PILL_CUE.duration,
  easing: `${ACCELERATE.easing} for the ${FLOAT_MINIMIZE.duration}ms shrink, then the pill's ${PILL_CUE.duration}ms cue`,
  ease: (t) =>
    ACCELERATE.ease(
      Math.min(1, (t * (FLOAT_MINIMIZE.duration + PILL_CUE.duration)) / FLOAT_MINIMIZE.duration),
    ),
};

/** A float coming back out of its pill to its place, on the pane curve as it opens; longer than it left. */
export const FLOAT_RESTORE: Timing = { duration: 180, ...PANE };

/** The restored float's fade in, over the first half of its way back. */
export const FLOAT_RESTORE_FADE: Timing = { duration: 90, ...OUT };

/*
 * Pane stacks. A new row comes by a key and its stack folds on the pane
 * clock; a resting drag swaps two rows at once; no drop leaves a stack or
 * moves a row in it. The drags below are new.
 */

/** A folded card sliding to its new place in the fold area while the others make room (today: a swap at once). */
export const STACK_SLIDE: Timing = { duration: 150, ...PANE };

/** A row leaving its stack for a split: it opens out of its card into the half it was dropped on. */
export const STACK_LEAVE: Timing = { duration: 180, ...PANE };

/** A pane joining a stack: it folds into its card in the fold area while the others make room. */
export const STACK_JOIN: Timing = { duration: 180, ...PANE };
