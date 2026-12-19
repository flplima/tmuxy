/** What a sidebar panel's pane runs, and how the client opens or places it (`commandHelpers.ts`). */

import type { PaneId, WindowId } from './ids';
import { LEFT_SIDEBAR_WIDGET } from './tmuxyConstants.gen';

/**
 * What a sidebar column runs: the tree widget, or (`null`) the default shell.
 * The tree runs by its installed path, never a bare `tmuxy`: PATH may hold a
 * stale launcher (one left pointing at an unmounted AppImage) that exits at
 * once and takes the column's window with it. A restore recognises a sidebar
 * by this command, so it is tmuxy-core's (`LEFT_SIDEBAR_WIDGET`).
 */
export const SIDEBAR_RUN = {
  left: LEFT_SIDEBAR_WIDGET,
  right: null,
} as const;

/** Where a sidebar panel's pane starts: the config dir, or the pane it splits from. */
export type PanelCwd = 'pane' | 'config';

/** What a sidebar panel's pane runs: a shell command line (none: the default shell) and where. */
export interface PanelRun {
  readonly command: string | null;
  readonly cwd: PanelCwd;
}

/** `side`'s column: with a `panel`, its pane runs it, tagged with its key; else the side's default. */
export interface SidebarOpening {
  readonly side: 'left' | 'right';
  readonly splitFrom: PaneId | null;
  readonly panel: { readonly run: PanelRun; readonly key: string } | null;
}

/** How to bring a panel's pane into its column (`domain/ui/panels.ts` `placePanelPane`). */
export interface PanelPlacement {
  readonly windowId: WindowId;
  /** The pane in the column now, parked by the move. */
  readonly current: PaneId;
  /** The tag the current pane gets before it is parked, when it has none. */
  readonly currentKey: string | null;
  readonly key: string;
  /** The parked pane to swap in, or null to start one. */
  readonly parked: PaneId | null;
  readonly run: PanelRun;
  /** The stash session must be made first. */
  readonly makeStash: boolean;
}
