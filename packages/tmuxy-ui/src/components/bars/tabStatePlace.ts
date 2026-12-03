/**
 * A tab's close button and its state mark share one slot when an area holds
 * both: which one a tab shows is decided here and nowhere else.
 */

import type { PaneStateName } from '../../domain/paneState';

export const TAB_STATE_MARK = 'core.tab.state-mark';
export const TAB_CLOSE_BUTTON = 'core.tab.close-button';

/**
 * Where a tab's state is drawn, given the ids its area shows: nowhere while
 * its panes are idle or the mark is hidden, in the close button's slot when
 * the area holds that button too, else as an item of its own.
 */
export type TabStatePlace = 'none' | 'own' | 'close-slot';

export function tabStatePlace(shownIds: readonly string[], state: PaneStateName): TabStatePlace {
  if (state === 'idle' || !shownIds.includes(TAB_STATE_MARK)) return 'none';
  return shownIds.includes(TAB_CLOSE_BUTTON) ? 'close-slot' : 'own';
}
