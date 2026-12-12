/**
 * What a Shift drag draws over the pane area (machines/drag/groupDrop.ts):
 * the pane it would join lit, the ghost of the pane a parked member would
 * become on the half the split gives it (its header too), and a chip with
 * the dragged pane's title by the pointer. The ghost tab of a join is the
 * target's header's own (PaneTab's `PaneTabGhost`).
 */

import type { GridOffset, PaneBox } from '../domain/paneGeometry';
import type { GridSlack } from '../domain/paneSlack';
import type { TmuxPane } from '../domain/client';
import { useAppSelector } from '../machines/appHooks';
import {
  selectShiftDrag,
  selectShiftJoinTarget,
  selectShiftLeave,
} from '../machines/selectors/layout';
import { splitHalf } from '../machines/drag/groupDrop';
import { cueBoxer } from './dragCueBox';
import { PaneFace } from './PaneTab';
import { getTabLabel } from './paneTabDisplay';

/** Where the chip sits from the pointer: above and right of it, clear of the cursor. */
const CHIP_OFFSET = { x: 16, y: -26 };

interface GroupDragCuesProps {
  panes: TmuxPane[];
  charWidth: number;
  charHeight: number;
  origin: GridOffset;
  slack: GridSlack;
}

const boxStyle = (box: PaneBox): React.CSSProperties => ({
  position: 'absolute',
  left: box.left,
  top: box.top,
  width: box.width,
  height: box.height,
});

export function GroupDragCues({ panes, charWidth, charHeight, origin, slack }: GroupDragCuesProps) {
  const shift = useAppSelector(selectShiftDrag);
  const joinId = useAppSelector(selectShiftJoinTarget);
  const leave = useAppSelector(selectShiftLeave);
  const dragged = useAppSelector((c) =>
    c.drag ? (c.panes.find((p) => p.tmuxId === c.drag?.draggedPaneId) ?? null) : null,
  );
  if (!shift || !dragged) return null;

  const boxOf = cueBoxer(charWidth, charHeight, origin, slack);
  const joinTarget = joinId ? panes.find((p) => p.tmuxId === joinId) : undefined;
  const leaveTarget = leave ? panes.find((p) => p.tmuxId === leave.targetId) : undefined;

  return (
    <>
      {joinTarget && (
        <div
          className="pane-join-cue"
          data-join-cue={joinTarget.tmuxId}
          style={boxStyle(boxOf(joinTarget))}
        />
      )}
      {leave && leaveTarget && (
        <LeaveGhost
          pane={dragged}
          box={boxOf({ ...leaveTarget, ...splitHalf(leaveTarget, leave.side) }, false)}
        />
      )}
      <DragChip label={getTabLabel(dragged)} />
    </>
  );
}

/**
 * A ghost of the pane `pane` would become on `box`, its header too: a
 * parked member leaving its group, a card leaving its stack
 * (`StackDragCues`), or, as `className` says, a card joining one.
 */
export function LeaveGhost({
  pane,
  box,
  className = '',
}: {
  pane: TmuxPane;
  box: PaneBox;
  className?: string;
}) {
  return (
    <div
      className={`pane-leave-ghost ${className}`}
      data-leave-ghost={pane.tmuxId}
      style={boxStyle(box)}
    >
      <div className="pane-leave-ghost-header">
        <PaneFace pane={pane} />
        <span className="pane-tab-title">{getTabLabel(pane)}</span>
      </div>
    </div>
  );
}

/** The chip by the pointer that carries a dragged pane's title (a row's titles, for a stack's card). */
export function DragChip({ label }: { label: string }) {
  // The pointer in the pane area's coordinates.
  const pointerX = useAppSelector((c) => (c.drag ? c.drag.currentX - c.drag.area.left : 0));
  const pointerY = useAppSelector((c) => (c.drag ? c.drag.currentY - c.drag.area.top : 0));
  return (
    <div
      className="pane-drag-chip"
      aria-hidden="true"
      style={{ left: pointerX + CHIP_OFFSET.x, top: pointerY + CHIP_OFFSET.y }}
    >
      {label}
    </div>
  );
}
