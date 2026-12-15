/**
 * A selection made with the mouse stays in the pane it started in, as it does
 * in a terminal with split panes.
 *
 * The browser's selection follows document order, and every pane's grid is
 * selectable: a drag that ran past a pane's edge went on into the neighbour,
 * highlighted the text in between, and copied it. While a drag lasts, the
 * other grids are unselectable (`styles/terminal.css`), and the moving end is
 * put back inside the starting pane, where the pointer would be if it stopped
 * at the pane's edge: a drag out to the right ends the row, out of the bottom
 * reaches the last row.
 */

import { useEffect } from 'react';
import { caretAt } from '../../infra/dom/nativeSelection';
import { dot, PANE_SURFACE, TERMINAL_LINE, TERMINAL_SELECTABLE } from '../../infra/dom/terminalDom';

/** The grid a drag started in, the one grid still selectable while it lasts. */
export const SELECTION_ORIGIN = 'terminal-selection-origin';
/** On the document element while a drag selects in one grid. */
export const SELECTING_ATTR = 'data-selecting';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The point inside `box` nearest `(x, y)`, half a pixel in from its edges:
 * a point on the edge itself hits whatever lies on the other side.
 */
export function clampToBox(x: number, y: number, box: Box): { x: number; y: number } {
  const inset = 0.5;
  return {
    x: Math.min(Math.max(x, box.left + inset), box.right - inset),
    y: Math.min(Math.max(y, box.top + inset), box.bottom - inset),
  };
}

/** The part of the grid the user sees: a scroll view's grid is taller than its pane. */
function shownBox(grid: Element): Box {
  const own = grid.getBoundingClientRect();
  const pane = grid.closest(PANE_SURFACE)?.getBoundingClientRect() ?? own;
  return {
    left: Math.max(own.left, pane.left),
    top: Math.max(own.top, pane.top),
    right: Math.min(own.right, pane.right),
    bottom: Math.min(own.bottom, pane.bottom),
  };
}

function gridOf(node: Node | null): Element | null {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  return el?.closest(dot(TERMINAL_SELECTABLE)) ?? null;
}

/**
 * The text position in `grid` at a point inside it. Hit-testing alone is not
 * enough at a pane's edge, where the resize divider lies over the last
 * pixels: the row under the point is found by its rectangle, and a point that
 * hits no text of that row takes the row's nearer end.
 */
function caretInGrid(
  grid: Element,
  at: { x: number; y: number },
): { node: Node; offset: number } | null {
  const row = [...grid.querySelectorAll(dot(TERMINAL_LINE))].find((line) => {
    const box = line.getBoundingClientRect();
    return box.height > 0 && at.y >= box.top && at.y < box.bottom;
  });
  if (!row) return null;
  const caret = caretAt(at.x, at.y);
  if (caret && row.contains(caret.node)) return caret;
  const box = row.getBoundingClientRect();
  return { node: row, offset: at.x < (box.left + box.right) / 2 ? 0 : row.childNodes.length };
}

/**
 * Put the selection's moving end back in `grid` when it has left it, at the
 * point of the grid nearest the pointer.
 */
export function containSelection(grid: Element, pointer: { x: number; y: number }): void {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.anchorNode) return;
  if (!grid.contains(selection.anchorNode)) return;
  const at = clampToBox(pointer.x, pointer.y, shownBox(grid));
  // With the pointer outside, the browser's own end is no guide: it puts it at
  // the nearest selectable text in document order, the start of some row.
  const inside = at.x === pointer.x && at.y === pointer.y;
  if (inside && gridOf(selection.focusNode) === grid) return;
  const focus = caretInGrid(grid, at);
  // Setting it fires `selectionchange` again, which lands here with it set.
  const focusNode = focus?.node ?? selection.anchorNode;
  const focusOffset = focus?.offset ?? selection.anchorOffset;
  if (focusNode === selection.focusNode && focusOffset === selection.focusOffset) return;
  selection.setBaseAndExtent(selection.anchorNode, selection.anchorOffset, focusNode, focusOffset);
}

/**
 * Hold every mouse selection to its grid, for the life of the page. A drag
 * that starts anywhere else (a dialog, an input, the preview widget, a
 * divider, a tab) is left alone.
 */
export function installSelectionContainment(): () => void {
  let origin: Element | null = null;
  const pointer = { x: 0, y: 0 };
  let frame = 0;

  const end = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    origin?.classList.remove(SELECTION_ORIGIN);
    document.documentElement.removeAttribute(SELECTING_ATTR);
    origin = null;
  };

  const follow = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  };

  const onDown = (e: PointerEvent) => {
    end();
    if (e.button !== 0 || e.pointerType === 'touch') return;
    // A press on the chrome selects nothing, with Shift held too: there Shift
    // is the drag's own (a pane's tab or header dragged to a group).
    const pressed = gridOf(e.target as Node | null);
    if (!pressed) return;
    // Shift+click extends the selection there already is, from its own grid.
    const anchored = e.shiftKey ? gridOf(document.getSelection()?.anchorNode ?? null) : null;
    const grid = anchored ?? pressed;
    origin = grid;
    follow(e);
    grid.classList.add(SELECTION_ORIGIN);
    document.documentElement.setAttribute(SELECTING_ATTR, '');
  };

  // Once a frame, after the browser has moved the selection for the move: a
  // pointer that leaves the pane at once leaves the browser's selection
  // collapsed, which no `selectionchange` reports.
  const onMove = (e: PointerEvent) => {
    if (!origin) return;
    follow(e);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (origin) containSelection(origin, pointer);
    });
  };

  const onChange = () => {
    if (origin) containSelection(origin, pointer);
  };

  // Capture on `pointerup`, so the selection is held before the release's own
  // listeners read it: the keyboard's focus hand-off (`pointerup`, which
  // collapses a selection it finds empty) and copy on select (`mouseup`).
  const onUp = (e: PointerEvent) => {
    if (!origin) return;
    follow(e);
    containSelection(origin, pointer);
    end();
  };

  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', end, true);
  document.addEventListener('selectionchange', onChange);
  return () => {
    end();
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', end, true);
    document.removeEventListener('selectionchange', onChange);
  };
}

export function useSelectionContainment(): void {
  useEffect(() => installSelectionContainment(), []);
}
