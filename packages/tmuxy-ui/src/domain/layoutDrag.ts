/**
 * What a drag of a pane does in a layout of its own: the panes it lifts, and
 * where a release would put them. Pure, and in cells: the app hit-tests the
 * pointer, draws the line, the lifted panes and the chip, and moves the
 * panes once tmux has the new layout (machines/drag/layoutDrop.ts). With
 * Shift held a drag is about pane groups in every layout, and none is asked.
 */

import type { PaneId } from './ids';
import type { Drawn, LayoutMotion, LookPane, PaneLook } from './paneLook';
import type { PaneTree } from './wire';

export interface DragScene {
  /** The tab's panes, as they are drawn. */
  panes: readonly Drawn<LookPane>[];
  tree: PaneTree | null;
  dragged: PaneId;
}

/** Where a release would put the pane. */
export interface LayoutDrop {
  /** The place, as the layout numbers them: the core's side of it reads this back (`Arrangement::land`). */
  place: number;
  /** The line that shows it: along one edge of these panes, taken together. */
  line: { along: readonly PaneId[]; edge: 'top' | 'bottom' };
}

/** A place beside the pane's own: a release there leaves the tab as it is. */
export const STAYS = 'stays';

export interface LayoutDrag {
  /** The panes the drag takes with it; null when it is dragged as in any tab. */
  lifts: (scene: DragScene) => readonly PaneId[] | null;
  /**
   * The drop with the pointer at `at`, in cells of the grid on screen,
   * fractions kept; `STAYS` where a release changes nothing; null where the
   * drag is any tab's (a rest swaps).
   */
  drop: (scene: DragScene, at: { x: number; y: number }) => LayoutDrop | typeof STAYS | null;
}

/** How a layout has its tab drawn and dragged. */
export interface LayoutView {
  /** The looks of a window's panes; null when they are drawn as tmux has them. */
  looks: (panes: readonly LookPane[], tree: PaneTree | null) => Map<PaneId, PaneLook> | null;
  /** Left out, the panes move on the app's own clock. */
  motion?: LayoutMotion;
  /** Left out, a drag is any tab's: a rest swaps two panes. */
  drag?: LayoutDrag;
}
