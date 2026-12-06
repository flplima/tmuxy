import type { TmuxPane } from '../../domain/client';
import type { PaneId } from '../../domain/ids';
import { paneBox, type GridOffset } from '../../domain/paneGeometry';
import { NO_SLACK, type GridSlack } from '../../domain/paneSlack';

function inBox(
  box: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): boolean {
  return x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height;
}

/** The pane under the pointer (px, container-relative), in the box PaneLayout draws it in. */
export function findSwapTarget(
  panes: TmuxPane[],
  draggedId: PaneId,
  mouseX: number,
  mouseY: number,
  charWidth: number,
  charHeight: number,
  origin: GridOffset,
  slack: GridSlack = NO_SLACK,
): PaneId | null {
  const pane = panes.find(
    (p) =>
      p.tmuxId !== draggedId &&
      inBox(
        paneBox(p, charWidth, charHeight, origin.x, origin.y, slack.panes.get(p.tmuxId)),
        mouseX,
        mouseY,
      ),
  );
  return pane?.tmuxId ?? null;
}
