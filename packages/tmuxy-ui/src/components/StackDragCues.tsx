/**
 * What a folded card's drag (machines/drag/stackDrop.ts) draws over the pane
 * area: a 3px accent line at the slot the row would move to, coming in on
 * the cue's clock, and the chip with the row's titles by the pointer. What
 * is carried stays where it is, faint (`.pane-stack-lifted`,
 * styles/pane-stack.css). With Shift held the drag is about pane groups, and
 * the chip is that drag's own (GroupDragCues).
 */

import { useAppSelector } from '../machines/appHooks';
import { selectShiftDrag, selectStackLifted, selectStackSlot } from '../machines/selectors/layout';
import { SLOT_LINE_PX } from '../machines/drag/stackDrop';
import { DragChip } from './GroupDragCues';
import { getTabLabel } from './paneTabDisplay';

export function StackDragCues() {
  const lifted = useAppSelector(selectStackLifted);
  const slot = useAppSelector(selectStackSlot);
  const shift = useAppSelector(selectShiftDrag);
  const allPanes = useAppSelector((c) => c.panes);
  if (!lifted) return null;
  const carried = lifted.flatMap((id) => allPanes.find((p) => p.tmuxId === id) ?? []);
  return (
    <>
      {slot && (
        <div
          className="pane-stack-slot"
          data-stack-slot={slot.slot}
          style={{ position: 'absolute', ...slot.line, height: SLOT_LINE_PX }}
        />
      )}
      {!shift && <DragChip label={carried.map((p) => getTabLabel(p)).join(' | ')} />}
    </>
  );
}
