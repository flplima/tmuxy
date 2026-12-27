/**
 * What a drag under a layout's own rules (machines/drag/layoutDrop.ts) draws
 * over the pane area: a 3px accent line where the panes would go, coming in
 * on the cue's clock, and the chip with their titles by the pointer. What is
 * carried stays where it is, faint (`.pane-lifted`, styles/pane-look.css).
 * With Shift held the drag is about pane groups, and the chip is that drag's
 * own (GroupDragCues).
 */

import { useAppSelector } from '../machines/appHooks';
import { selectLayoutDrop, selectLifted, selectShiftDrag } from '../machines/selectors/layout';
import { DROP_LINE_PX } from '../machines/drag/layoutDrop';
import { DragChip } from './GroupDragCues';
import { getTabLabel } from './paneTabDisplay';

export function LayoutDragCues() {
  const lifted = useAppSelector(selectLifted);
  const drop = useAppSelector(selectLayoutDrop);
  const shift = useAppSelector(selectShiftDrag);
  const allPanes = useAppSelector((c) => c.panes);
  if (!lifted) return null;
  const carried = lifted.flatMap((id) => allPanes.find((p) => p.tmuxId === id) ?? []);
  return (
    <>
      {drop && (
        <div
          className="pane-drop-line"
          data-drop-place={drop.place}
          style={{ position: 'absolute', ...drop.line, height: DROP_LINE_PX }}
        />
      )}
      {!shift && <DragChip label={carried.map((p) => getTabLabel(p)).join(' | ')} />}
    </>
  );
}
