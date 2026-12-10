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

/** A split's new pane, opening out of the split side's edge (as today's 180ms). */
export const SPLIT_GROW: Timing = { duration: 180, ...PANE };

/** The new pane's fade in, over the first half of its growth. */
export const SPLIT_FADE_IN: Timing = { duration: 90, ...OUT };

/** A close: the pane folds to its outer edge while the one left grows; shorter than the split. */
export const CLOSE_FOLD: Timing = { duration: 150, ...PANE };

/** The closed pane's fade out, done before it is a sliver. */
export const CLOSE_FADE_OUT: Timing = { duration: 100, ...OUT };

/** Two panes trading places, by a swap or a drop (today: at once). */
export const SWAP_GLIDE: Timing = { duration: 150, ...PANE };

/** Under reduced motion: a fade in place, with no movement, for what appears or goes. */
export const REDUCED_FADE: Timing = { duration: 80, ...OUT };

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
