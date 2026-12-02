/**
 * A tab's two areas (docs/CUSTOMIZATION.md): `tab.left` before its title,
 * `tab.right` after it. What each `core.tab.*` part draws is here; a `text`
 * item is expanded for that tab (its own active pane). Reordering, the pane
 * drop and the hover preview belong to the tab, not to its items.
 */

import type { ReactNode } from 'react';
import { TabJumpHint } from '../JumpHint';
import { PaneStateMark } from '../PaneStateMark';
import { Tooltip } from '../Tooltip';
import { TmuxOp } from '../../domain/commands';
import { keyHint, withKeyHint } from '../../domain/keyLabels';
import { actionKeyHint } from '../../domain/actions/keys';
import type { PaneStateName } from '../../domain/paneState';
import type { TmuxWindow } from '../../domain/client';
import type { KeyBindings } from '../../domain/wire';
import { AreaItems, BuiltinSlot, type BarClasses, type ItemAttrs } from './BarItem';
import { useBarAreas } from './useBarAreas';
import { TAB_AREAS, type TabArea } from './areas';

/** What the tab knows that its parts draw from. */
export interface TabScope {
  readonly window: TmuxWindow;
  /** Its 1-based place in the strip. */
  readonly position: number;
  /** Its icon, drawn while all its panes are idle. */
  readonly icon: string;
  /** What its busiest pane is doing. */
  readonly state: PaneStateName;
  readonly keybindings: KeyBindings | null;
}

const ZOOM_TOGGLE = TmuxOp.ZoomToggle({ paneId: null });

/** What the tab's busiest pane is doing; while all are idle, the tab's icon. */
function TabMark({ icon, state }: { icon: string; state: PaneStateName }) {
  if (state !== 'idle') return <PaneStateMark state={state} className="tab-mark" />;
  return (
    <span className="tab-mark" aria-hidden="true">
      {icon}
    </span>
  );
}

/** What each `core.tab.*` part draws, by id; the window's state shows on a background tab too. */
function tabBuiltin(id: string, scope: TabScope): ReactNode {
  const { window, keybindings } = scope;
  switch (id) {
    case 'core.tab.state-mark':
      return <TabMark icon={scope.icon} state={scope.state} />;
    case 'core.tab.jump-hint':
      return <TabJumpHint position={scope.position} />;
    case 'core.tab.stacked-badge':
      return window.collapsible ? (
        <Tooltip
          label={withKeyHint('Stacked Panes', actionKeyHint(keybindings, 'core.tab.stack-toggle'))}
        >
          <span className="tab-flag" aria-label="Stacked Panes">
            {''}
          </span>
        </Tooltip>
      ) : null;
    case 'core.tab.zoom-badge':
      return window.zoomed ? (
        <Tooltip label={withKeyHint('Pane Zoom', keyHint(keybindings, ZOOM_TOGGLE))}>
          <span className="tab-flag" aria-label="Pane Zoom">
            ⛶
          </span>
        </Tooltip>
      ) : null;
    default:
      return null;
  }
}

const TAB_CLASSES: BarClasses = { value: 'tab-item', action: 'tab-item' };

/** The items of one area of a tab. */
export function TabItems({ area, scope }: { area: TabArea; scope: TabScope }) {
  const windowId = scope.window.id;
  const entries = useBarAreas(TAB_AREAS, { windowId });
  const builtin = (id: string, attrs: ItemAttrs) => (
    <BuiltinSlot attrs={attrs}>{tabBuiltin(id, scope)}</BuiltinSlot>
  );
  return (
    <AreaItems
      area={area}
      entries={entries[area]}
      builtin={builtin}
      scope={{ windowId }}
      classes={TAB_CLASSES}
    />
  );
}
