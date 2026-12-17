import type { CSSProperties } from 'react';
import { CHAR_HEIGHT } from '../constants/layout';

export const DEFAULT_FONT_SIZE = 15;
const MIN_FONT_SIZE = 9;
const MAX_FONT_SIZE = 21;

/** The chrome's small text (sidebar, status line) is 80% of the chrome's size, rounded to whole pixels. */
export function smallFontSize(size: number): number {
  return Math.round(size * 0.8);
}

/**
 * The size the panes' text is drawn at: the chrome's plus the user's offset,
 * so a change of the one size moves both.
 */
export function terminalFontSize(size: number, offset: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size + offset));
}

/**
 * `--tmuxy-terminal-font-size` is set only where the panes differ from the
 * chrome: everything that draws terminal text falls back to
 * `--tmuxy-font-size`, so a theme or a page that sets that one sizes both.
 */
export function applyFontSize(size: number, terminalOffset: number): void {
  const root = document.documentElement.style;
  root.setProperty('--tmuxy-font-size', `${size}px`);
  root.setProperty('--tmuxy-small-font-size', `${smallFontSize(size)}px`);
  const terminal = terminalFontSize(size, terminalOffset);
  if (terminal === size) root.removeProperty('--tmuxy-terminal-font-size');
  else root.setProperty('--tmuxy-terminal-font-size', `${terminal}px`);
}

/** Row height over font size: 24px rows at the 15px terminal size. */
export const ROW_RATIO = CHAR_HEIGHT / DEFAULT_FONT_SIZE;

/** The row that text of `px` is drawn on, in whole pixels. */
export function rowHeightAt(px: number): number {
  return Math.max(1, Math.round(px * ROW_RATIO));
}

/** The type of an element that draws its own cells (a fitted grid, a sidebar's terminal), whatever the root's sizes are. */
export function gridFontStyle(
  px: number,
): Record<'--tmuxy-font-size' | '--tmuxy-terminal-font-size', string> {
  return { '--tmuxy-font-size': `${px}px`, '--tmuxy-terminal-font-size': `${px}px` };
}

/** The pane grid's own type and row, where they are not the root's (`selectGridType`). */
export interface GridType {
  /** Null where the grid's text is the root's and only its rows differ. */
  fontSize: number | null;
  rowHeight: number;
}

/** A [`GridType`], scoped to the element that draws the grid so the chrome keeps its own. */
export function gridTypeStyle(type: GridType | null): CSSProperties {
  if (!type) return {};
  return {
    ...(type.fontSize !== null && gridFontStyle(type.fontSize)),
    '--line-height-terminal': `${type.rowHeight}px`,
    '--pane-header-height': `${type.rowHeight}px`,
  } as CSSProperties;
}

/** The terminal text's size in px where `el` is, or 0 where none is set. */
export function terminalFontPx(el: Element): number {
  const style = getComputedStyle(el);
  const read = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  return read('--tmuxy-terminal-font-size') || read('--tmuxy-font-size');
}

export function isFontSize(size: number): boolean {
  return Number.isInteger(size) && size >= MIN_FONT_SIZE && size <= MAX_FONT_SIZE;
}

export function isTerminalFontOffset(offset: number): boolean {
  return Number.isInteger(offset) && Math.abs(offset) <= MAX_FONT_SIZE - MIN_FONT_SIZE;
}

export function increaseFontSize(current: number): number {
  return Math.min(current + 1, MAX_FONT_SIZE);
}

export function decreaseFontSize(current: number): number {
  return Math.max(current - 1, MIN_FONT_SIZE);
}
