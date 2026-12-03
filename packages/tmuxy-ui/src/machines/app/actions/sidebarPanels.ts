/**
 * Which panel a sidebar column shows (docs/CUSTOMIZATION.md, `sidebar.left`
 * and `sidebar.right`). The pick is the window's `@tmuxy-sidebar-panel`, so
 * every client shows the same; a `pane` or `page` panel's pane is brought
 * into the column's window from the stash, or started there
 * (`domain/ui/panels.ts`).
 */

import { sendTo } from 'xstate';
import { act, type Ctx, type Enqueue } from '../actionTypes';
import { TmuxOp } from '../../../domain/commands';
import { sidebarWindow } from '../../../domain/windows';
import {
  DEFAULT_PANE_PANEL,
  gonePanes,
  isDrawnPanel,
  panelPaneKey,
  paneKeyFor,
  panelRun,
  placePanelPane,
  type SidebarPanel,
} from '../../../domain/ui/panels';
import { LEFT_SIDEBAR_WIDGET } from '../../../domain/tmuxyConstants.gen';
import { EMPTY_UI_LAYOUT } from '../../../domain/ui/layout';
import type { SidebarSide } from '../../types/domain';
import { selectSidebarPane } from '../../selectors/panesAndSidebars';
import { selectShownPanel, selectSidebarPanels } from '../../selectors/sidebarPanels';
import { patchSidebar } from './sidebars';

/**
 * Ask for the server's panes, to bring a `pane` or `page` panel's pane into
 * the column. A drawn panel needs none, unless the column's pane is one the
 * layout lost (`always`).
 */
function requestPanelPane(
  enqueue: Enqueue,
  side: SidebarSide,
  panel: SidebarPanel,
  always = false,
) {
  if (isDrawnPanel(panel) && !always) return;
  enqueue(sendTo('tmux', { type: 'FETCH_PANEL_PANES' as const, side, panelId: panel.id }));
}

/** Write the window's pick, when the column has a window and it says otherwise. */
function writePanelTag(context: Ctx, enqueue: Enqueue, side: SidebarSide, id: string) {
  const window = sidebarWindow(context.windows, side);
  if (!window || window.sidebarPanel === id) return;
  enqueue(
    sendTo('tmux', {
      type: 'SEND_OP' as const,
      op: TmuxOp.SetWindowTag({ windowId: window.id, tag: 'sidebar-panel', value: id }),
    }),
  );
}

export const sidebarPanelsActions = {
  /**
   * Show a panel: the pick is this client's at once and the window's for
   * every client; a shut column opens, leaving the keyboard where it is; a
   * column that holds the keyboard takes it again, for what the panel is.
   */
  sidebarPanels_show: act(({ context, event, enqueue }) => {
    if (event.type !== 'SHOW_SIDEBAR_PANEL') return;
    const { side } = event;
    const panel = selectSidebarPanels(context, side).find((p) => p.id === event.id);
    if (!panel) return;
    patchSidebar(enqueue, side, { panel: panel.id });
    writePanelTag(context, enqueue, side, panel.id);
    if (selectSidebarPane(context, side)) requestPanelPane(enqueue, side, panel);
    if (!context.sidebars[side].open && context.sidebarPeek !== side && !context.phoneLayout) {
      enqueue.raise({ type: 'TOGGLE_SIDEBAR' as const, side, keepKeyboard: true });
    } else if (context.keyboardOwner.kind === side) {
      enqueue.raise({ type: 'FOCUS_SIDEBAR' as const, side });
    }
  }),

  /** The server's panes are read: bring the shown panel's pane into the column, if it is not there. */
  sidebarPanels_place: act(({ context, event, enqueue }) => {
    if (event.type !== 'PANEL_PANES_LOADED') return;
    const { side } = event;
    const panel = selectShownPanel(context, side);
    const pane = selectSidebarPane(context, side);
    if (panel.id !== event.panelId || !pane?.windowId) return;
    const session = context.sessionName;
    const key = paneKeyFor(side, panel, session);
    const live = selectSidebarPanels(context, side).map((p) => paneKeyFor(side, p, session));
    const gone = gonePanes(event.rows, key, live);
    const placement = placePanelPane(
      event.rows,
      {
        windowId: pane.windowId,
        current: pane.tmuxId,
        fallbackKey: panelPaneKey(side, DEFAULT_PANE_PANEL[side], session),
      },
      key,
      panelRun(panel, LEFT_SIDEBAR_WIDGET),
    );
    // A drawn panel is drawn over whatever the column runs; its pane is
    // brought back only to replace one whose plugin was removed.
    if (!placement || (isDrawnPanel(panel) && !gone.includes(pane.tmuxId))) return;
    enqueue(sendTo('tmux', { type: 'SEND_OP' as const, op: TmuxOp.PlaceSidebarPanel(placement) }));
    // Then the removed plugins' panes go, the one just moved out included.
    for (const paneId of gone) {
      enqueue(sendTo('tmux', { type: 'SEND_OP' as const, op: TmuxOp.KillPane({ paneId }) }));
    }
  }),
};

/**
 * One column's panel against a model update: a pick is this client's until
 * the window's tag changes (its echo, or another client's pick); a window
 * that appears is told the pick and handed the shown panel's pane.
 */
function reconcilePanel(prev: Ctx, next: Ctx, side: SidebarSide, enqueue: Enqueue) {
  const was = sidebarWindow(prev.windows, side);
  const now = sidebarWindow(next.windows, side);
  if (!now) return;
  const picked = prev.sidebars[side].panel ?? null;
  if (was && (was.sidebarPanel ?? null) !== (now.sidebarPanel ?? null)) {
    if (picked !== null) patchSidebar(enqueue, side, { panel: null });
    return;
  }
  if (was) return;
  if (picked !== null) writePanelTag(next, enqueue, side, picked);
  requestPanelPane(enqueue, side, selectShownPanel(next, side));
}

/**
 * A layout has arrived. The first: until now the client knew only the
 * defaults, so a column whose window was already here was read as showing
 * its first panel, and a pick naming a `pane` or `page` panel never had its
 * pane brought in. Bring it in now, as a window that appears is handed its.
 * A later one asks only for a column whose shown panel it took away (its
 * plugin removed): the column shows the next one, and the lost one's pane
 * goes.
 */
export function reconcilePanelsOnLayout(prev: Ctx, next: Ctx, enqueue: Enqueue) {
  const first = prev.uiLayout === EMPTY_UI_LAYOUT;
  for (const side of ['left', 'right'] as const) {
    if (!sidebarWindow(next.windows, side)) continue;
    const shown = selectShownPanel(next, side);
    if (first) {
      requestPanelPane(enqueue, side, shown);
      continue;
    }
    const was = selectShownPanel(prev, side).id;
    if (!selectSidebarPanels(next, side).some((p) => p.id === was)) {
      requestPanelPane(enqueue, side, shown, true);
    }
  }
}

/** Both columns' panels against a model update (`prev` → `next`). */
export function reconcilePanels(prev: Ctx, next: Ctx, enqueue: Enqueue) {
  reconcilePanel(prev, next, 'left', enqueue);
  reconcilePanel(prev, next, 'right', enqueue);
}
