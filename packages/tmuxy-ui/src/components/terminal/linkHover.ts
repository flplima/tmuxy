/**
 * Terminal pointer handler for link hover state: translates mouseover/mouseout
 * targets inside `.terminal-content` into link-instance highlight updates.
 */

import { clearHotLinks, markLinkHot } from '../../infra/dom/linkHover';
import { dot, TERMINAL_CONTENT } from '../../infra/dom/terminalDom';

export function setLinkHot(target: EventTarget | null, hot: boolean): void {
  const el = target instanceof Element ? target : null;
  const grid = el?.closest(dot(TERMINAL_CONTENT)) ?? null;
  if (!grid) return;

  const anchor = el?.closest<HTMLAnchorElement>('a[href]') ?? null;
  if (!anchor) {
    // Entering non-link text inside the grid clears any link whose mouseout
    // was skipped (e.g. after pressing the modifier without moving the pointer).
    if (hot) clearHotLinks();
    return;
  }

  markLinkHot(anchor, grid, hot);
}
