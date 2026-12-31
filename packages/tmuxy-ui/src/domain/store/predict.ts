/**
 * What a prediction is given and what it gives back: the shapes ops.ts and the
 * predictors beside it (paneOps.ts, windowOps.ts, joinPane.ts) share. Here,
 * not in ops.ts, which imports the predictors: they would import it back.
 */

import type { PaneId } from '../ids';
import type { Patch } from './types';

export interface PredictContext {
  readonly defaultShell: string;
  /** MRU pane order, used by Navigate to break overlap ties (mirrors tmux's
   *  window_pane_choose_best ranking by active_point). */
  readonly paneActivationOrder: ReadonlyArray<PaneId>;
}

export interface PredictResult {
  readonly patch: Patch;
  readonly meta: Readonly<Record<string, unknown>>;
  /** The op leaves the focus where it is shown (`FOCUS_STAYS`). */
  readonly focusStays?: true;
}

/**
 * The prediction for a focus op tmux will move nothing for: the pane or tab
 * is the one in focus, or there is none that way. A null prediction says
 * less, that where the focus goes is not known here. This one neither counts
 * as a move (`focusSettlesAt`) nor lets go of the pins already held.
 */
export const FOCUS_STAYS: PredictResult = { patch: (s) => s, meta: {}, focusStays: true };
