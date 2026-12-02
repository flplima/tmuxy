/**
 * A pane header's two areas (docs/CUSTOMIZATION.md): `pane-header.left`
 * before the pane's title (or a group's tabs), `pane-header.right` after
 * it. What each `core.pane-header.*` item draws is here; a `text` item is
 * expanded for the pane the header shows. The header stays one row: every
 * item is drawn in its line.
 */

import type { MouseEvent, ReactNode } from 'react';
import { Tooltip } from '../Tooltip';
import { PaneFace } from '../PaneTab';
import { TmuxOp } from '../../domain/commands';
import { keyHint } from '../../domain/keyLabels';
import type { KeyBindings } from '../../domain/wire';
import type { TmuxPane } from '../../domain/client';
import { AreaItems, BuiltinSlot, type BarClasses, type ItemAttrs } from './BarItem';
import { useBarAreas } from './useBarAreas';
import { PANE_HEADER_AREAS, type PaneHeaderArea } from './areas';

/** What the header knows that its built-ins draw from. */
export interface PaneHeaderScope {
  /** The pane the header belongs to. */
  readonly pane: TmuxPane;
  /** The pane it shows: in a group, the member in front. */
  readonly shownPane: TmuxPane;
  readonly grouped: boolean;
  readonly titleOverride?: string;
  readonly keybindings: KeyBindings | null;
  readonly onMenu: (e: MouseEvent) => void;
  readonly onClose: (e: MouseEvent) => void;
  /** Only a float has one. */
  readonly onMinimize?: () => void;
}

function markedTooltip(keybindings: KeyBindings | null): string {
  const mark = keyHint(keybindings, TmuxOp.MarkPane({ marked: true }));
  const clear = keyHint(keybindings, TmuxOp.MarkPane({ marked: false }));
  const keys = [mark && `${mark} marks`, clear && `${clear} clears`].filter(Boolean).join(', ');
  return keys ? `Marked pane — ${keys}` : 'Marked pane';
}

/** A lone pane's leading icon, which is the button that opens its pane menu (a group's tabs carry their own). */
function PaneMenuButton({ scope }: { scope: PaneHeaderScope }) {
  return (
    <Tooltip label="Pane menu">
      <button
        className="pane-header-icon-menu"
        onClick={scope.onMenu}
        aria-haspopup="menu"
        aria-label="Pane menu"
      >
        <PaneFace pane={scope.pane} titleOverride={scope.titleOverride} />
      </button>
    </Tooltip>
  );
}

/** Marked (`prefix m`) is a state of the pane shown, spelled out: a lone ⚑ says nothing about what it marks. */
function MarkedFlag({ scope }: { scope: PaneHeaderScope }) {
  return (
    <Tooltip label={markedTooltip(scope.keybindings)}>
      <span className="pane-header-mark" data-testid="pane-header-mark">
        MARKED<span aria-hidden="true"> ⚑</span>
      </span>
    </Tooltip>
  );
}

/** A float's minimize button, sending it to the queue at its tab's bottom edge. */
function MinimizeButton({ onMinimize }: { onMinimize: () => void }) {
  return (
    <Tooltip label="Minimize">
      <button
        className="pane-header-minimize"
        onClick={(e) => {
          e.stopPropagation();
          onMinimize();
        }}
        aria-label="Minimize float"
      >
        {'−'}
      </button>
    </Tooltip>
  );
}

function CloseButton({ scope }: { scope: PaneHeaderScope }) {
  return (
    <Tooltip label="Close pane">
      <button className="pane-header-close" onClick={scope.onClose} aria-label="Close pane">
        ✕
      </button>
    </Tooltip>
  );
}

/** What each `core.pane-header.*` item draws, by id; nothing when it has nothing to show here. */
function paneHeaderBuiltin(id: string, scope: PaneHeaderScope): ReactNode {
  // A group's tabs carry their own menu face and ✕.
  switch (id) {
    case 'core.pane-header.menu':
      return scope.grouped ? null : <PaneMenuButton scope={scope} />;
    case 'core.pane-header.marked':
      return scope.shownPane.marked ? <MarkedFlag scope={scope} /> : null;
    case 'core.pane-header.minimize':
      return scope.grouped || !scope.onMinimize ? null : (
        <MinimizeButton onMinimize={scope.onMinimize} />
      );
    case 'core.pane-header.close':
      return scope.grouped ? null : <CloseButton scope={scope} />;
    default:
      return null;
  }
}

const PANE_HEADER_CLASSES: BarClasses = {
  value: 'pane-header-item',
  action: 'pane-header-item pane-header-action',
};

/** The items of one area of a header, for the pane it shows. */
export function PaneHeaderItems({ area, scope }: { area: PaneHeaderArea; scope: PaneHeaderScope }) {
  const paneId = scope.shownPane.tmuxId;
  const entries = useBarAreas(PANE_HEADER_AREAS, { paneId });
  const builtin = (id: string, attrs: ItemAttrs) => (
    <BuiltinSlot attrs={attrs}>{paneHeaderBuiltin(id, scope)}</BuiltinSlot>
  );
  return (
    <AreaItems
      area={area}
      entries={entries[area]}
      builtin={builtin}
      scope={{ paneId }}
      classes={PANE_HEADER_CLASSES}
    />
  );
}
