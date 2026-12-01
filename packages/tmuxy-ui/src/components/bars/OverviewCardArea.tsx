/**
 * The `overview.card` area (docs/CUSTOMIZATION.md): the caption row of each
 * card of the tabs overview. What each `core.overview.*` part draws is
 * here; a `text` item is expanded for that card's tab. Picking, dragging and
 * reordering a card belong to the card, not to its items.
 */

import type { ReactNode } from 'react';
import { Tooltip } from '../Tooltip';
import type { TmuxWindow } from '../../domain/client';
import { AreaItems, BuiltinSlot, type BarClasses, type ItemAttrs } from './BarItem';
import { useBarAreas } from './useBarAreas';
import { OVERVIEW_AREAS } from './areas';

/** What the card knows that its parts draw from. */
interface OverviewCardScope {
  readonly window: TmuxWindow;
  /** Its 1-based place among the cards. */
  readonly position: number;
  readonly onClose: () => void;
}

function CloseMark({ onClose }: { onClose: () => void }) {
  return (
    <Tooltip label="Close tab">
      {/* An ARIA option may hold no control of its own, so this pointer
          shortcut for Delete is no button and is hidden from assistive
          technology. */}
      <span
        className="tab-overview-slot-close"
        aria-hidden="true"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        ✕
      </span>
    </Tooltip>
  );
}

/** What each `core.overview.*` part draws, by id. */
function overviewBuiltin(id: string, scope: OverviewCardScope): ReactNode {
  switch (id) {
    case 'core.overview.label':
      return (
        <span className="tab-overview-slot-label">
          {scope.position}:{scope.window.name || `Tab ${scope.position}`}
        </span>
      );
    case 'core.overview.close':
      return <CloseMark onClose={scope.onClose} />;
    default:
      return null;
  }
}

const OVERVIEW_CLASSES: BarClasses = { value: 'tab-overview-item', action: 'tab-overview-item' };

/** The items of one card's caption row. */
export function OverviewCardItems({ scope }: { scope: OverviewCardScope }) {
  const windowId = scope.window.id;
  const entries = useBarAreas(OVERVIEW_AREAS, { windowId });
  const builtin = (id: string, attrs: ItemAttrs) => (
    <BuiltinSlot attrs={attrs}>{overviewBuiltin(id, scope)}</BuiltinSlot>
  );
  return (
    <AreaItems
      area="overview.card"
      entries={entries['overview.card']}
      builtin={builtin}
      scope={{ windowId }}
      classes={OVERVIEW_CLASSES}
    />
  );
}
