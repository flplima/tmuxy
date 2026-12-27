/** The layouts that draw their panes in a way of their own, and the tab each is on. */

import type { PaneId } from './ids';
import type { LayoutDrag } from './layoutDrag';
import { withLooks, type Drawn, type LayoutMotion, type LookPane, type PaneLook } from './paneLook';
import { stackDrag } from './stackDrag';
import { stackLooks } from './stackFold';
import type { PaneTree } from './wire';

/** How a layout has its tab drawn and dragged. */
export interface LayoutView {
  /** The looks of a window's panes; null when they are drawn as tmux has them. */
  looks: (panes: readonly LookPane[], tree: PaneTree | null) => Map<PaneId, PaneLook> | null;
  /** Left out, the panes move on the app's own clock. */
  motion?: LayoutMotion;
  /** Left out, a drag is any tab's: a rest swaps two panes. */
  drag?: LayoutDrag;
}

/** Stacked Panes, as the app draws and drags it. */
const STACK: LayoutView = { looks: stackLooks, drag: stackDrag };

interface LayoutWindow {
  id: string;
  collapsible?: boolean;
  zoomed?: boolean;
  paneTree?: PaneTree | null;
}

/** The view of a tab's layout; null for a tiled tab, and a zoomed one, which is one pane as tmux has it. */
export const layoutViewOf = (window: LayoutWindow | undefined): LayoutView | null =>
  window?.collapsible && !window.zoomed ? STACK : null;

/** Every pane as the screen draws it: with its look, in a tab whose layout gives it one. */
export function drawPanes<P extends LookPane & { windowId: string }>(
  panes: P[],
  windows: readonly LayoutWindow[],
): Drawn<P>[] {
  const mapped = new Map<PaneId, Drawn<P>>();
  for (const w of windows) {
    const view = layoutViewOf(w);
    if (!view || !w.paneTree) continue;
    const own = panes.filter((p) => p.windowId === w.id);
    for (const p of withLooks(own, view.looks(own, w.paneTree))) mapped.set(p.tmuxId, p);
  }
  return mapped.size === 0 ? panes : panes.map((p) => mapped.get(p.tmuxId) ?? p);
}
