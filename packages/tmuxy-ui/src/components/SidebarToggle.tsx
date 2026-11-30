/**
 * Each toggle keeps a fixed place in the header (the left one after the menu,
 * the right one at the far end): opening a column widens the cluster around
 * the title, not the toggle, so the click that opened it closes it from the
 * same spot. A click on the tree's toggle opens it beside the panes and
 * leaves the keyboard where it was, since typing on is meant for the pane; a
 * click on the terminal column's toggle moves the keyboard into it, opened to
 * be typed in. Either column's key binding moves the keyboard into it.
 */

import { useAppSend, useAppSelector } from '../machines/appHooks';
import { SidebarGlyph } from './SidebarColumn';
import { Tooltip } from './Tooltip';
import { useSidebarPeekToggle } from './useSidebarPeek';
import { selectKeyBindings } from '../machines/selectors/ui';
import { withKeyHint } from '../domain/keyLabels';
import { actionKeyHint } from '../domain/actions/keys';
import './SidebarToggle.css';

interface SidebarToggleProps {
  side: 'left' | 'right';
}

const LABELS = {
  left: { aria: 'Toggle tree sidebar', action: 'core.sidebar.left.toggle', keepKeyboard: true },
  right: {
    aria: 'Toggle terminal sidebar',
    action: 'core.sidebar.right.toggle',
    keepKeyboard: false,
  },
} as const;

export function SidebarToggle({ side }: SidebarToggleProps) {
  const send = useAppSend();
  const shown = useAppSelector((ctx) => ctx.sidebars[side].open);
  const peeking = useAppSelector((ctx) => ctx.sidebarPeek === side);
  const keybindings = useAppSelector(selectKeyBindings);
  const labels = LABELS[side];
  const title = withKeyHint(labels.aria, actionKeyHint(keybindings, labels.action));
  const peek = useSidebarPeekToggle(side, !shown);

  return (
    // The peeking column already answers what the button does, and the
    // tooltip would sit over its first rows.
    <Tooltip label={peeking ? '' : title}>
      <button
        className={`sidebar-toggle sidebar-toggle-${side}${shown ? ' sidebar-toggle-active' : ''}`}
        aria-label={labels.aria}
        aria-pressed={shown}
        onPointerEnter={peek.onPointerEnter}
        onPointerLeave={peek.onPointerLeave}
        onClick={() => send({ type: 'TOGGLE_SIDEBAR', side, keepKeyboard: labels.keepKeyboard })}
      >
        <SidebarGlyph side={side} />
      </button>
    </Tooltip>
  );
}
