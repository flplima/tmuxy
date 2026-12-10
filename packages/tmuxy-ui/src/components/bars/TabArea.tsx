/**
 * A tab's two areas (docs/CUSTOMIZATION.md): `tab.left` before its title,
 * `tab.right` after it. What each `core.tab.*` part draws is here; a `text`
 * item is expanded for that tab (its own active pane). Reordering, the pane
 * drop and the hover preview belong to the tab, not to its items.
 *
 * The tab's icon gives way to its state while there is one, in the same box,
 * and the close button at its end is always there.
 */

import type { ReactNode } from 'react';
import { TabJumpHint } from '../JumpHint';
import { PaneStateMark } from '../PaneStateMark';
import { Tooltip } from '../Tooltip';
import { TmuxOp } from '../../domain/commands';
import { actionRun } from '../../machines/actionRuns';
import { useAppSend } from '../../machines/appHooks';
import { MenuIcon } from '../menus/MenuIcons';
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
  /**
   * Its icon (`core.tab.icon`): an emoji its name starts with, else its
   * circled number; its state is drawn there instead while there is one.
   */
  readonly icon: string;
  /** What its busiest pane is doing. */
  readonly state: PaneStateName;
  readonly keybindings: KeyBindings | null;
}

const ZOOM_TOGGLE = TmuxOp.ZoomToggle({ paneId: null });

/**
 * The tab's icon, or what its busiest pane is doing while that is not idle.
 * The mark is laid over the icon's box and the icon only hidden, so the tab
 * keeps its width when a state comes or goes.
 */
function TabIcon({ icon, state }: { icon: string; state: PaneStateName }) {
  return (
    <span className="tab-icon-slot" data-state={state === 'idle' ? undefined : state}>
      <span className="tab-icon" aria-hidden="true">
        {icon}
      </span>
      <PaneStateMark state={state} className="tab-mark" />
    </span>
  );
}

/**
 * The close button at the tab's end, dimmed until the pointer is on the tab.
 * The click is the tab menu's Close, for this tab, with its guard; it
 * neither selects the tab nor drags it.
 */
function TabClose({ scope }: { scope: TabScope }) {
  const send = useAppSend();
  const { window } = scope;
  const close = () => {
    const run = actionRun('core.tab.close', { windowId: window.id });
    if (run.kind === 'op') send({ type: 'DISPATCH_OP', op: run.op });
  };
  return (
    <Tooltip label={`Close tab ${window.name || scope.position}`}>
      {/* A tab may hold no control of its own (its children are
          presentational), so this pointer shortcut is no button and is
          hidden from assistive technology, like the overview card's ✕: the
          keyboard closes a tab through its menu, Ctrl+W or `tab x`. */}
      <span
        className="tab-close"
        aria-hidden="true"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        <MenuIcon name="close" />
      </span>
    </Tooltip>
  );
}

/** What each `core.tab.*` part draws, by id; the window's state shows on a background tab too. */
function tabBuiltin(id: string, scope: TabScope): ReactNode {
  const { window, keybindings } = scope;
  switch (id) {
    case 'core.tab.icon':
      return <TabIcon icon={scope.icon} state={scope.state} />;
    case 'core.tab.close-button':
      return <TabClose scope={scope} />;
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
