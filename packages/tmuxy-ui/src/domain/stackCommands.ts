/**
 * A stack's row verb, which tmux lacks: the monitor rewrites it into one
 * control-mode line (`layout::row_move`).
 */

import type { PaneId } from './ids';
import { STACK_MOVE_VERB } from './tmuxyConstants.gen';

/** The stack's ops, as `TmuxOp` variants. */
export type StackOps = {
  /** Move the stack row holding `paneId` before the row at `slot`. */
  StackMove: { readonly paneId: PaneId; readonly slot: number };
};

export const spellStack = (op: StackOps['StackMove']): string =>
  `${STACK_MOVE_VERB} ${op.paneId} ${op.slot}`;
