/**
 * The top bar's three areas (docs/CUSTOMIZATION.md): `topbar.left` before
 * the tabs, `topbar.actions` right after them, `topbar.right` at the far
 * end. What each `core.topbar.*` item draws is here; the clusters, the tab
 * list, the drag region and the room for macOS's window buttons stay
 * StatusBar.tsx's.
 */

import type { ReactNode } from 'react';
import { isMacTauri } from '../../infra/desktopWindow';
import { AppMenu } from '../menus/AppMenu';
import { SidebarToggle } from '../SidebarToggle';
import { SidebarTitle } from '../SidebarTitle';
import { TabStripScroll } from '../TabStripScroll';
import { LinkLatencyBadge } from '../LinkLatencyBadge';
import { NewTabButton } from '../NewTabButton';
import { TabOverviewToggle } from '../TabOverviewToggle';
import { AreaItems, BuiltinSlot, type BarClasses, type ItemAttrs } from './BarItem';
import type { AreaEntries, TopBarArea } from './areas';

/** What the bar knows that its built-ins draw from. */
export interface TopBarScope {
  readonly dockedLeft: boolean;
  readonly dockedRight: boolean;
  /** A phone's strip leaves the link's round trip to its bottom view. */
  readonly latency: boolean;
}

/** What each `core.topbar.*` item draws, by id; nothing when it has nothing to show here. */
function topBarBuiltin(id: string, scope: TopBarScope): ReactNode {
  switch (id) {
    case 'core.topbar.menu':
      // On macOS's desktop app the native menu bar holds the app menu.
      return isMacTauri ? null : <AppMenu />;
    case 'core.topbar.left-sidebar':
      return <SidebarToggle side="left" />;
    case 'core.topbar.left-sidebar-title':
      return scope.dockedLeft ? <SidebarTitle side="left" /> : null;
    case 'core.topbar.scroll':
      return <TabStripScroll />;
    case 'core.topbar.latency':
      return scope.latency ? <LinkLatencyBadge /> : null;
    case 'core.topbar.new-tab':
      return <NewTabButton />;
    case 'core.topbar.overview':
      return <TabOverviewToggle />;
    case 'core.topbar.right-sidebar-title':
      return scope.dockedRight ? <SidebarTitle side="right" /> : null;
    case 'core.topbar.right-sidebar':
      return <SidebarToggle side="right" />;
    default:
      return null;
  }
}

const TOPBAR_CLASSES: BarClasses = {
  value: 'topbar-item',
  action: 'topbar-item topbar-action',
};

/** The items of one top bar area, in order. */
export function TopBarItems({
  area,
  entries,
  scope,
}: {
  area: TopBarArea;
  entries: AreaEntries<TopBarArea>;
  scope: TopBarScope;
}) {
  const builtin = (id: string, attrs: ItemAttrs) => (
    <BuiltinSlot attrs={attrs}>{topBarBuiltin(id, scope)}</BuiltinSlot>
  );
  return (
    <AreaItems area={area} entries={entries[area]} builtin={builtin} classes={TOPBAR_CLASSES} />
  );
}
