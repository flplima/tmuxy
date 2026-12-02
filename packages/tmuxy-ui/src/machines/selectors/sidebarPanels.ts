/**
 * The panels of each sidebar column (`domain/ui/panels.ts`): which it can
 * show and which it shows now, from the layout, this client's pick and the
 * column window's `@tmuxy-sidebar-panel`.
 */

import type { AppMachineContext } from '../types/context';
import type { SidebarSide } from '../types/domain';
import { sidebarWindow } from '../../domain/windows';
import {
  paneKeyFor,
  panelRun,
  shownPanel,
  sidebarPanels,
  type SidebarPanel,
} from '../../domain/ui/panels';
import { LEFT_SIDEBAR_WIDGET } from '../../domain/tmuxyConstants.gen';

/** The panels `side`'s column can show, in order. */
export function selectSidebarPanels(
  context: Pick<AppMachineContext, 'uiLayout'>,
  side: SidebarSide,
): readonly SidebarPanel[] {
  return sidebarPanels(context.uiLayout, side);
}

/** The panel `side`'s column shows: this client's pick, else the window's, else the first. */
export function selectShownPanel(
  context: Pick<AppMachineContext, 'uiLayout' | 'sidebars' | 'windows'>,
  side: SidebarSide,
): SidebarPanel {
  const picked = context.sidebars[side].panel ?? null;
  const tagged = sidebarWindow(context.windows, side)?.sidebarPanel ?? null;
  return shownPanel(selectSidebarPanels(context, side), picked ?? tagged);
}

/**
 * What a column's first pane runs: the shown panel's, so a column made while
 * a `pane` panel is picked starts with it. A drawn panel's pane holds the
 * column's place with the tree widget.
 */
export function selectOpeningPanel(context: AppMachineContext, side: SidebarSide) {
  const panel = selectShownPanel(context, side);
  return {
    run: panelRun(panel, LEFT_SIDEBAR_WIDGET),
    key: paneKeyFor(side, panel, context.sessionName),
  };
}
