/**
 * DOM primitives for terminal link hover state.
 *
 * One link can span several `<a>` elements (soft-wrapped rows, program-wrapped
 * rows, or styled/selected runs on one row). Hovering any fragment marks only
 * the anchors of that link instance — never an unrelated occurrence of the
 * same URL elsewhere in the pane.
 */

import {
  dot,
  TERMINAL_AUTOLINK,
  TERMINAL_CONTENT,
  TERMINAL_HYPERLINK,
  TERMINAL_LINE,
  TERMINAL_LINK_HOT,
} from './terminalDom';

const hotAnchors = new Set<HTMLAnchorElement>();
const AUTOLINK_SELECTOR = `a.${TERMINAL_AUTOLINK}[href]`;

function sameUngroupedAnchor(
  el: Element | null,
  href: string | null,
  isOsc: boolean,
): el is HTMLAnchorElement {
  return (
    el instanceof HTMLAnchorElement &&
    !el.dataset.linkGroup &&
    el.getAttribute('href') === href &&
    el.classList.contains(TERMINAL_HYPERLINK) === isOsc
  );
}

function contiguousRowAnchors(
  seed: HTMLAnchorElement,
  href: string | null,
  isOsc: boolean,
): HTMLAnchorElement[] {
  const before: HTMLAnchorElement[] = [];
  let prev = seed.previousElementSibling;
  while (sameUngroupedAnchor(prev, href, isOsc)) {
    before.push(prev);
    prev = prev.previousElementSibling;
  }
  before.reverse();

  const after: HTMLAnchorElement[] = [];
  let next = seed.nextElementSibling;
  while (sameUngroupedAnchor(next, href, isOsc)) {
    after.push(next);
    next = next.nextElementSibling;
  }
  return [...before, seed, ...after];
}

function adjacentLine(line: HTMLElement, dir: -1 | 1): HTMLElement | null {
  const sibling = dir === 1 ? line.nextElementSibling : line.previousElementSibling;
  if (!(sibling instanceof HTMLElement) || !sibling.classList.contains(TERMINAL_LINE)) return null;
  // In scrollback, rows carry `data-row` and may have gaps when a held
  // selection keeps distant rows mounted alongside the visible window.
  if (line.dataset.row !== undefined && sibling.dataset.row !== undefined) {
    if (Number(sibling.dataset.row) !== Number(line.dataset.row) + dir) return null;
  }
  return sibling;
}

export function linkInstanceAnchors(anchor: HTMLAnchorElement, grid: Element): HTMLAnchorElement[] {
  const group = anchor.dataset.linkGroup;
  if (group) {
    const matches: HTMLAnchorElement[] = [];
    for (const a of grid.querySelectorAll<HTMLAnchorElement>('a[data-link-group]')) {
      if (a.dataset.linkGroup === group) matches.push(a);
    }
    return matches;
  }

  const line = anchor.closest<HTMLElement>(dot(TERMINAL_LINE));
  if (!line || !grid.contains(line)) return [anchor];

  const href = anchor.getAttribute('href');
  const isOsc = anchor.classList.contains(TERMINAL_HYPERLINK);
  const seedSpan = contiguousRowAnchors(anchor, href, isOsc);
  const result: HTMLAnchorElement[] = [...seedSpan];

  // Walk upward across soft-wrapped rows when this row's link begins at col 0.
  let upLine = line;
  let upFirst = seedSpan[0];
  while (upFirst === upLine.firstElementChild) {
    const prevLine = adjacentLine(upLine, -1);
    if (!prevLine || prevLine.dataset.wrapped !== 'true') break;
    const prevLast = prevLine.lastElementChild;
    if (!sameUngroupedAnchor(prevLast, href, isOsc)) break;
    const prevSpan = contiguousRowAnchors(prevLast, href, isOsc);
    result.unshift(...prevSpan);
    upLine = prevLine;
    upFirst = prevSpan[0];
  }

  // Walk downward across soft-wrapped rows when this row's link reaches the wrap edge.
  let downLine = line;
  let downLast = seedSpan[seedSpan.length - 1];
  while (downLine.dataset.wrapped === 'true' && downLast === downLine.lastElementChild) {
    const nextLine = adjacentLine(downLine, 1);
    if (!nextLine) break;
    const nextFirst = nextLine.firstElementChild;
    if (!sameUngroupedAnchor(nextFirst, href, isOsc)) break;
    const nextSpan = contiguousRowAnchors(nextFirst, href, isOsc);
    result.push(...nextSpan);
    downLine = nextLine;
    downLast = nextSpan[nextSpan.length - 1];
  }

  return result;
}

export function clearHotLinks(predicate?: (a: HTMLAnchorElement) => boolean): void {
  if (hotAnchors.size === 0) return;
  for (const a of [...hotAnchors]) {
    if (!predicate || predicate(a)) {
      a.classList.remove(TERMINAL_LINK_HOT);
      hotAnchors.delete(a);
    }
  }
}

export function markLinkHot(anchor: HTMLAnchorElement, grid: Element, hot: boolean): void {
  const anchors = linkInstanceAnchors(anchor, grid);
  if (hot) {
    const next = new Set(anchors);
    clearHotLinks((a) => !next.has(a));
    for (const a of anchors) {
      a.classList.add(TERMINAL_LINK_HOT);
      hotAnchors.add(a);
    }
  } else {
    for (const a of anchors) {
      a.classList.remove(TERMINAL_LINK_HOT);
      hotAnchors.delete(a);
    }
  }
}

export function clearHotAutolinks(): void {
  clearHotLinks((a) => a.classList.contains(TERMINAL_AUTOLINK));
}

export function highlightAutolinkAtPoint(x: number, y: number): void {
  if (typeof document.elementFromPoint !== 'function') return;
  const el = document.elementFromPoint(x, y);
  const anchor = el?.closest<HTMLAnchorElement>(AUTOLINK_SELECTOR) ?? null;
  const grid = anchor?.closest(dot(TERMINAL_CONTENT)) ?? null;
  if (anchor && grid) markLinkHot(anchor, grid, true);
}
