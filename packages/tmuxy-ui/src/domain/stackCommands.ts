/**
 * A stack's row verbs, which tmux lacks: the monitor rewrites each into one
 * control-mode line (`layout::row_move`, `layout::stack_shift`).
 */

import type { PaneId } from './ids';
import type { Side } from './paneGeometry';
import { STACK_JOIN_VERB, STACK_LEAVE_VERB, STACK_MOVE_VERB } from './tmuxyConstants.gen';

/** The stack's ops, as `TmuxOp` variants. */
export type StackOps = {
  /** Move the stack row holding `paneId` before the row at `slot`. */
  StackMove: { readonly paneId: PaneId; readonly slot: number };
  /** Take the folded row of `paneId` out of its stack, beside `targetId` of the open row on `side`. */
  StackLeave: { readonly paneId: PaneId; readonly targetId: PaneId; readonly side: Side };
  /** Fold `paneId`, of the open row, into its stack as a row before the row at `slot`. */
  StackJoin: { readonly paneId: PaneId; readonly slot: number };
};

/** One of them as its `TmuxOp` value. */
type StackOp = { [K in keyof StackOps]: { readonly _tag: K } & StackOps[K] }[keyof StackOps];

export function spellStack(op: StackOp): string {
  switch (op._tag) {
    case 'StackMove':
      return `${STACK_MOVE_VERB} ${op.paneId} ${op.slot}`;
    case 'StackLeave':
      return `${STACK_LEAVE_VERB} ${op.paneId} ${op.targetId} ${op.side}`;
    case 'StackJoin':
      return `${STACK_JOIN_VERB} ${op.paneId} ${op.slot}`;
  }
}
