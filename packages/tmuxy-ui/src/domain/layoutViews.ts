/** The layouts that draw their panes in a way of their own, and the tab each is on. */

import type { PaneId } from './ids';
import { withLooks, type Drawn, type LayoutView, type LookPane } from './paneLook';
import { STACK_VIEW } from './stackFold';
import type { PaneTree } from './wire';

interface LayoutWindow {
  id: string;
  collapsible?: boolean;
  zoomed?: boolean;
  paneTree?: PaneTree | null;
}

/** The view of a tab's layout; null for a tiled tab, and a zoomed one, which is one pane as tmux has it. */
export const layoutViewOf = (window: LayoutWindow | undefined): LayoutView | null =>
  window?.collapsible && !window.zoomed ? STACK_VIEW : null;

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
