/**
 * The rows of a `list` panel as the column draws them: a tree its `exec`
 * printed, flattened to the rows on screen, each with its depth and a key
 * that names its place (`0.2.1`). A row with children is folded until it is
 * opened.
 */

import type { UiListRow } from './itemValues';

export interface ShownListRow {
  readonly key: string;
  readonly depth: number;
  readonly row: UiListRow;
  readonly hasChildren: boolean;
  readonly open: boolean;
  /** The key of the row it is a child of, or null at the top. */
  readonly parent: string | null;
}

/** The rows on screen: every top row, and the children of each open one. */
export function shownListRows(
  rows: readonly UiListRow[],
  open: ReadonlySet<string>,
): ShownListRow[] {
  const out: ShownListRow[] = [];
  const walk = (list: readonly UiListRow[], depth: number, parent: string | null) => {
    list.forEach((row, i) => {
      const key = parent === null ? String(i) : `${parent}.${i}`;
      const hasChildren = (row.children?.length ?? 0) > 0;
      const isOpen = hasChildren && open.has(key);
      out.push({ key, depth, row, hasChildren, open: isOpen, parent });
      if (isOpen) walk(row.children ?? [], depth + 1, key);
    });
  };
  walk(rows, 0, null);
  return out;
}

/** What a key does in a list: move the cursor, open or fold a row, run it, or leave. */
type ListKey = 'down' | 'up' | 'run' | 'open' | 'fold' | 'close';

const KEYS: Readonly<Record<string, ListKey>> = {
  j: 'down',
  ArrowDown: 'down',
  k: 'up',
  ArrowUp: 'up',
  Enter: 'run',
  l: 'open',
  ArrowRight: 'open',
  h: 'fold',
  ArrowLeft: 'fold',
  q: 'close',
};

/** What one of the list's keys does, worked out from the rows on screen and the cursor. */
export type ListStep =
  | { readonly kind: 'select'; readonly key: string }
  | { readonly kind: 'run'; readonly row: ShownListRow }
  | { readonly kind: 'fold'; readonly key: string; readonly open: boolean }
  | { readonly kind: 'leave' }
  | { readonly kind: 'close' }
  | { readonly kind: 'none' };

const NONE: ListStep = { kind: 'none' };

/** Where the cursor moves `by` rows, held to the list. */
function moved(rows: readonly ShownListRow[], at: number, by: number): ListStep {
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + by))];
  return next ? { kind: 'select', key: next.key } : NONE;
}

/**
 * What `meaning` does at row `at` of a list in `side`'s column. Opening a
 * row that has nothing more to open, or folding one at the top, leaves the
 * column toward the panes, as the tree's `l` and the arrows do.
 */
export function listStep(
  rows: readonly ShownListRow[],
  at: number,
  meaning: ListKey,
  side: 'left' | 'right',
): ListStep {
  const row = rows[at];
  switch (meaning) {
    case 'down':
      return moved(rows, at, 1);
    case 'up':
      return moved(rows, at, -1);
    case 'run':
      return row ? { kind: 'run', row } : NONE;
    case 'open':
      return opened(row, side);
    case 'fold':
      return folded(row, side);
    case 'close':
      return { kind: 'close' };
  }
}

/** `l`: open a folded row, else leave the left column. */
function opened(row: ShownListRow | undefined, side: 'left' | 'right'): ListStep {
  if (row?.hasChildren && !row.open) return { kind: 'fold', key: row.key, open: true };
  return side === 'left' ? { kind: 'leave' } : NONE;
}

/** `h`: fold an open row, else go to its parent, else leave the right column. */
function folded(row: ShownListRow | undefined, side: 'left' | 'right'): ListStep {
  if (row?.open) return { kind: 'fold', key: row.key, open: false };
  if (row?.parent) return { kind: 'select', key: row.parent };
  return side === 'right' ? { kind: 'leave' } : NONE;
}

/** The list's own meaning of `key`, as the tree reads the same keys; null for any other. */
export function listKey(key: string): ListKey | null {
  return Object.prototype.hasOwnProperty.call(KEYS, key) ? KEYS[key] : null;
}
