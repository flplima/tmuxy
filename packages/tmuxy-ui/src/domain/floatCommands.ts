/**
 * Float window ops: launching a float (`OpenFloat`) and promoting a single-pane
 * float window into a regular tab (`FloatToTab`).
 */

import type { PaneId, WindowId } from './ids';

/** Every `@tmuxy-float-*` option a float window carries, unset when converting it into a tab. */
export const FLOAT_WINDOW_OPTIONS = [
  '@tmuxy-float-parent',
  '@tmuxy-float-width',
  '@tmuxy-float-height',
  '@tmuxy-float-drawer',
  '@tmuxy-float-bg',
  '@tmuxy-float-noheader',
  '@tmuxy-float-minimized',
] as const;

/** Float ops, as `TmuxOp` variants. */
export type FloatOps = {
  /** A float running `command` (its words), over the tab `splitFrom` is in. */
  OpenFloat: { readonly command: readonly string[]; readonly splitFrom: PaneId | null };
  /** Convert a single-pane float window into a regular tab and select it. */
  FloatToTab: { readonly windowId: WindowId };
};

/**
 * One word of the shell line a double-quoted `run-shell "…"` runs. The shell
 * quoting is `quote`'s; on top of it, tmux's parser reads `\`, `"` and `$`
 * inside its double quotes (a `\'` would reach the shell as a bare `'`, and
 * `it's` as `its`), and run-shell expands a `#` before the shell sees it.
 */
export function shellWordInRunShell(word: string, quoteWord: (text: string) => string): string {
  return quoteWord(word)
    .replace(/[\\"$]/g, '\\$&')
    .replace(/#/g, '##');
}
