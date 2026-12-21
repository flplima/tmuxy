/**
 * The DOM contract of the pane grid: the class names the terminal renderer
 * and the pane chrome draw, and the selectors everything else finds them by
 * (the selection, links, the pointer hooks, the keyboard and gesture actors).
 * The stylesheets spell the same names (`styles/terminal.css`,
 * `styles/pane-layout.css`).
 */

/** One rendered row of a pane. */
export const TERMINAL_LINE = 'terminal-line';
/** The grid of rows, live or scrollback. */
export const TERMINAL_CONTENT = 'terminal-content';
/** A grid whose text the browser may select. */
export const TERMINAL_SELECTABLE = 'terminal-selectable';
/** A row the browser's selection runs past. */
export const TERMINAL_LINE_SELECTED = 'terminal-line-selected-on';
/** An OSC 8 hyperlink anchor (always live). */
export const TERMINAL_HYPERLINK = 'terminal-hyperlink';
/** An auto-detected URL anchor (armed only while the link modifier is held). */
export const TERMINAL_AUTOLINK = 'terminal-autolink';
/** Every anchor of a link instance while one of its fragments is hovered. */
export const TERMINAL_LINK_HOT = 'terminal-link-hot';
/** The cursor's anchor cell; the cursor itself is drawn over it. */
export const TERMINAL_CURSOR = 'terminal-cursor';
/** A pane's header strip: its tabs and buttons, not the terminal. */
export const PANE_HEADER = 'pane-header';

export const dot = (className: string): string => `.${className}`;

/**
 * A pane's own surface: the wrapper a tiled pane or a widget draws in, and a
 * float's container. Focusable for the pointer, and the terminal's. The tree's
 * pane rows carry a pane id too, but they are chrome.
 */
export const PANE_SURFACE = '.pane-wrapper[data-pane-id], .float-container[data-pane-id]';

/**
 * Controls drawn inside a pane that take a finger's tap and mouse clicks
 * themselves: a question's buttons, a restore's offer, the selection's Copy and
 * Cancel. Both `usePaneTouch` and `usePaneMouse` leave events starting inside
 * one alone, so neither suppresses a tap's click nor clears copy mode's
 * selection on `mouseup` before the button's click runs.
 */
export const OWN_TOUCH = '[data-own-touch]';

/**
 * The pane header's controls: its buttons and a group member's tab (with the
 * tab's menu face and ✕). A tap on one is that control's click; a hold or a
 * slide that starts there is still the pane's (`usePaneTouch`).
 */
export const HEADER_CONTROL = '.pane-header button, .pane-header [role="tab"]';

export const TILED_PANE = '.pane-layout-item[data-pane-id]';
