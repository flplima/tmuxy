/**
 * What a drag in a stack draws over the pane area. A folded card's drag
 * (machines/drag/stackDrop.ts): a 3px accent line at the slot the row would
 * move to, coming in on the cue's clock, and the chip with the row's titles
 * by the pointer. A Shift drag (machines/drag/stackShift.ts): a ghost of the
 * pane on the half of the open row's pane a card would leave to, or a ghost
 * card at the slot a pane would join at, where the cards make room for it
 * (components/stackShiftMotion.ts); the chip is the Shift drag's own
 * (GroupDragCues). What is carried stays where it is, faint
 * (`.pane-stack-lifted`, styles/pane-stack.css).
 */

import type { TmuxPane } from '../domain/client';
import type { GridOffset } from '../domain/paneGeometry';
import type { GridSlack } from '../domain/paneSlack';
import { cardLook, foldOf, type PaneFold } from '../domain/stackFold';
import { useAppSelector } from '../machines/appHooks';
import {
  selectShiftDrag,
  selectStackLifted,
  selectStackShift,
  selectStackSlot,
} from '../machines/selectors/layout';
import { SLOT_LINE_PX } from '../machines/drag/stackDrop';
import { splitHalf } from '../machines/drag/groupDrop';
import { cueBoxer } from './dragCueBox';
import { DragChip, LeaveGhost } from './GroupDragCues';
import { getTabLabel } from './paneTabDisplay';

interface StackDragCuesProps {
  panes: readonly TmuxPane[];
  charWidth: number;
  charHeight: number;
  origin: GridOffset;
  slack: GridSlack;
  /** The card a pane joining the stack would take. */
  card: Omit<PaneFold, 'half'> | null;
}

export function StackDragCues({
  panes,
  charWidth,
  charHeight,
  origin,
  slack,
  card,
}: StackDragCuesProps) {
  const lifted = useAppSelector(selectStackLifted);
  const slot = useAppSelector(selectStackSlot);
  const shift = useAppSelector(selectShiftDrag);
  const stackShift = useAppSelector(selectStackShift);
  const allPanes = useAppSelector((c) => c.panes);
  if (!lifted) return null;
  const carried = lifted.flatMap((id) => allPanes.find((p) => p.tmuxId === id) ?? []);
  const label = carried.map((p) => getTabLabel(p)).join(' | ');
  const boxOf = cueBoxer(charWidth, charHeight, origin, slack);
  const target =
    stackShift?.kind === 'leave' ? panes.find((p) => p.tmuxId === stackShift.targetId) : undefined;
  const open = panes.filter((p) => !foldOf(p));
  return (
    <>
      {slot && (
        <div
          className="pane-stack-slot"
          data-stack-slot={slot.slot}
          style={{ position: 'absolute', ...slot.line, height: SLOT_LINE_PX }}
        />
      )}
      {stackShift?.kind === 'leave' && target && (
        <LeaveGhost
          pane={carried[0]}
          box={boxOf({ ...target, ...splitHalf(target, stackShift.side) }, false)}
        />
      )}
      {stackShift?.kind === 'join' && card && open.length > 0 && (
        <LeaveGhost
          pane={carried[0]}
          className="pane-stack-ghost"
          box={(() => {
            // The open row's width, on the card's rows, standing in by its step.
            const left = Math.min(...open.map((p) => boxOf(p).left));
            const right = Math.max(...open.map((p) => boxOf(p).left + boxOf(p).width));
            const look = cardLook(open[0], card);
            const inset = look.inset?.left ?? 0;
            const rows = boxOf({ ...open[0], look });
            return { ...rows, left: left + inset, width: right - left - 2 * inset };
          })()}
        />
      )}
      {!shift && <DragChip label={label} />}
    </>
  );
}
