/**
 * A tab's two areas (docs/CUSTOMIZATION.md): `tab.left` before its title,
 * `tab.right` after it. What each `core.tab.*` part draws is here; a `text`
 * item is expanded for that tab (its own active pane). Reordering, the pane
 * drop and the hover preview belong to the tab, not to its items.
 *
 * The close button and the state mark share one slot when an area holds
 * both (`tabStatePlace`): the state shows in the button's place while there
 * is one, and the pointer on the tab brings the button back (WindowTabs.css).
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
import {
  TAB_CLOSE_BUTTON,
  TAB_STATE_MARK,
  tabStatePlace,
  type TabStatePlace,
} from './tabStatePlace';

/** What the tab knows that its parts draw from. */
export interface TabScope {
  readonly window: TmuxWindow;
  /** Its 1-based place in the strip. */
  readonly position: number;
  /** Its icon (`core.tab.icon`): an emoji its name starts with, else its circled number. */
  readonly icon: string;
  /** What its busiest pane is doing. */
  readonly state: PaneStateName;
  readonly keybindings: KeyBindings | null;
}

const ZOOM_TOGGLE = TmuxOp.ZoomToggle({ paneId: null });

/**
 * The slot at the tab's end: the close button, with the state mark over it
 * while there is a state to show. Both sit in one box, so the tab keeps its
 * width when one gives way to the other. The click is the tab menu's Close,
 * for this tab, with its guard; it neither selects the tab nor drags it.
 */
function TabCloseSlot({ scope, state }: { scope: TabScope; state: PaneStateName }) {
  const send = useAppSend();
  const { window } = scope;
  const close = () => {
    const run = actionRun('core.tab.close', { windowId: window.id });
    if (run.kind === 'op') send({ type: 'DISPATCH_OP', op: run.op });
  };
  return (
    <span className="tab-end" data-state={state === 'idle' ? undefined : state}>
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
      <PaneStateMark state={state} className="tab-mark" />
    </span>
  );
}

/** What each `core.tab.*` part draws, by id; the window's state shows on a background tab too. */
function tabBuiltin(id: string, scope: TabScope, statePlace: TabStatePlace): ReactNode {
  const { window, keybindings } = scope;
  switch (id) {
    case 'core.tab.icon':
      return (
        <span className="tab-icon" aria-hidden="true">
          {scope.icon}
        </span>
      );
    case TAB_STATE_MARK:
      return statePlace === 'own' ? (
        <PaneStateMark state={scope.state} className="tab-mark" />
      ) : null;
    case TAB_CLOSE_BUTTON:
      return (
        <TabCloseSlot scope={scope} state={statePlace === 'close-slot' ? scope.state : 'idle'} />
      );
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
  const statePlace = tabStatePlace(
    entries[area].map((e) => e.id),
    scope.state,
  );
  const builtin = (id: string, attrs: ItemAttrs) => (
    <BuiltinSlot attrs={attrs}>{tabBuiltin(id, scope, statePlace)}</BuiltinSlot>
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
