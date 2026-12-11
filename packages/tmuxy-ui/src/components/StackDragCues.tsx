/**
 * What a folded card's drag draws over the pane area
 * (machines/drag/stackDrop.ts): a 3px accent line at the slot the row would
 * move to, coming in on the cue's clock, and the chip with the row's titles
 * by the pointer. The card itself stays where it is, faint
 * (`.pane-stack-lifted`, styles/pane-stack.css).
 */

import { useAppSelector } from '../machines/appHooks';
import { selectStackLifted, selectStackSlot } from '../machines/selectors/layout';
import { SLOT_LINE_PX } from '../machines/drag/stackDrop';
import { DragChip } from './GroupDragCues';
import { getTabLabel } from './paneTabDisplay';

export function StackDragCues() {
  const lifted = useAppSelector(selectStackLifted);
  const slot = useAppSelector(selectStackSlot);
  const panes = useAppSelector((c) => c.panes);
  if (!lifted) return null;
  const label = lifted
    .flatMap((id) => panes.find((p) => p.tmuxId === id) ?? [])
    .map((p) => getTabLabel(p))
    .join(' | ');
  return (
    <>
      {slot && (
        <div
          className="pane-stack-slot"
          data-stack-slot={slot.slot}
          style={{ position: 'absolute', ...slot.line, height: SLOT_LINE_PX }}
        />
      )}
      <DragChip label={label} />
    </>
  );
}
