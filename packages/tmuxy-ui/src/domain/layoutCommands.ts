/**
 * What a drag in a tab whose layout has drags of its own sends, which tmux
 * lacks: the monitor has the layout rewrite it into one control-mode line
 * (`layout::Arrangement::land`).
 */

import type { PaneId } from './ids';
import { LAYOUT_DROP_VERB } from './tmuxyConstants.gen';

/** The layouts' ops, as `TmuxOp` variants. */
export type LayoutOps = {
  /** Put `paneId` at `place`, as its tab's layout numbers them (domain/layoutDrag.ts). */
  LayoutDrop: { readonly paneId: PaneId; readonly place: number };
};

export const spellLayoutDrop = (op: LayoutOps['LayoutDrop']): string =>
  `${LAYOUT_DROP_VERB} ${op.paneId} ${op.place}`;
