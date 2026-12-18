/**
 * A stack's fold area: every folded row of a tab shares the same two rows of
 * height, however many there are, and the open row keeps the rest (the tab's
 * rows minus two). The folded rows are cards behind the open one: the
 * nearest has its header (one row) and a quarter of what is left; the others
 * share the other three quarters as thin edges, the furthest at the outer
 * side. With folded rows on both sides of the open one, each side has one
 * row: its nearest card's header, the others tucked behind it.
 *
 * tmux gives each folded row its own lines (a header and one blank row), so
 * the core makes a stacked tab's window taller than the client by what the
 * folded rows take past the two rows (`layout::fold_extra_rows` in
 * tmuxy-core), and this maps tmux's lines to the rows on screen: the folded
 * rows into the band (`fold` on each of their panes), the open row moved up
 * by the extra lines. Every surface that draws or hit-tests a pane reads the
 * mapped box (`paneBox`).
 */

import type { PaneId } from './ids';
import type { PaneTree } from './wire';

/** The rows of height every folded row of a stack shares. */
export const FOLD_ROWS = 2;

/** How many cards behind the nearest show an edge; any further are tucked behind the last. */
export const MAX_EDGES = 4;

/** How many steps back a folded card can be drawn; one further back looks the same. */
export const STACK_STEPS = MAX_EDGES + 1;

/** How far a card stands in from each side, per step back, in pixels. */
export const STACK_STEP_INSET_PX = 12;

/** How strongly a card is drawn, per step back: 0.8, 0.64, 0.51, 0.41, 0.33. */
export const STACK_STEP_FADE = 0.8;

/** One side's cards, nearest first: `n` cards in `budget` rows. */
function side(n: number, budget: number): number[] {
  if (n === 0) return [];
  const edges = Math.min(n - 1, MAX_EDGES);
  if (edges === 0) return [budget];
  // Past the nearest card's header row, a quarter goes to it and the rest to the edges.
  const edge = ((budget - 1) * 3) / 4 / edges;
  return Array.from({ length: n }, (_, i) => {
    if (i === 0) return budget - edge * edges;
    return i <= edges ? edge : 0;
  });
}

/**
 * The rows each folded card is drawn on, top to bottom: `above` cards over
 * the open row, then `below` under it. Together they are exactly
 * `FOLD_ROWS`, the nearest card on each side the largest.
 */
export function foldRows(above: number, below: number): { above: number[]; below: number[] } {
  const budget = above > 0 && below > 0 ? FOLD_ROWS / 2 : FOLD_ROWS;
  return { above: side(above, budget).reverse(), below: side(below, budget) };
}

/** A card's step back from the open row: 1 for the nearest, at most `STACK_STEPS`. */
export const foldStep = (fromNearest: number) => Math.min(fromNearest, MAX_EDGES) + 1;

/** A card's inset from each side, in pixels, at a step back. */
export const stackInset = (step: number) => step * STACK_STEP_INSET_PX;

/** A card's strength at a step back. */
export const stackFade = (step: number) => STACK_STEP_FADE ** step;

/**
 * Where a folded pane is drawn: the rows of the fold area its card takes
 * (`row` its top, `rows` its height, both in fractions of a row), how far
 * back it is, and, for a folded row of panes side by side, which side of it
 * this one is (its card stands in on its outer side only).
 */
export interface PaneFold {
  row: number;
  rows: number;
  step: number;
  half?: 'left' | 'right' | 'middle';
}

/** A pane as the screen draws it: with its card's place when its row is folded. */
export type Folded<P> = P & { fold?: PaneFold };

interface Cells {
  tmuxId: PaneId;
  x: number;
  y: number;
  width: number;
  height: number;
}

const leaves = (tree: PaneTree): PaneId[] =>
  typeof tree === 'string' ? [tree] : tree.children.flatMap(leaves);

/** The panes of each first-level row of a stack, top to bottom; null when the root is not rows. */
function firstLevelRows(tree: PaneTree | null): PaneId[][] | null {
  if (tree === null || typeof tree === 'string' || !tree.vertical) return null;
  return tree.children.map(leaves);
}

export const sameFold = (a?: PaneFold, b?: PaneFold) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.row === b.row &&
    a.rows === b.rows &&
    a.step === b.step &&
    a.half === b.half);

/** Each pane as last mapped, by the pane tmux reported: an unchanged pane keeps its identity. */
const placed = new WeakMap<object, Cells & { fold?: PaneFold }>();

function place<P extends Cells>(pane: P, y: number, fold?: PaneFold): Folded<P> {
  const last = placed.get(pane);
  if (last && last.y === y && sameFold(last.fold, fold)) return last as Folded<P>;
  const shown: Folded<P> = fold ? { ...pane, y, fold } : { ...pane, y };
  placed.set(pane, shown);
  return shown;
}

/**
 * The tab has rows to fold: its top split puts panes one above the other.
 * Side by side, or a single pane, there is nothing to fold (the core's rule
 * too, `layout::fold_extra_rows`).
 */
export const canFold = (tree: PaneTree | null): boolean => (firstLevelRows(tree)?.length ?? 0) >= 2;

const halfOf = (i: number, n: number): PaneFold['half'] =>
  n === 1 ? undefined : i === 0 ? 'left' : i === n - 1 ? 'right' : 'middle';

/**
 * A stacked window's panes as the screen draws them: tmux's lines mapped so
 * the folded rows share the two-row band and the open row keeps the rest.
 * The open row is the one tmux has expanded (the only row with a pane taller
 * than one line), so a state caught between a focus change and the core's
 * relayout is drawn as tmux has it. The panes are returned unchanged when
 * the window is not a stack in shape (one row, or not one row open).
 *
 * A folded pane keeps tmux's height (one line, the TerminalPane hides it) and
 * its `y` is the row under its card's top, so the panes still sort top to
 * bottom; its box is `fold`'s (`paneBox`).
 */
export function foldStack<P extends Cells>(panes: P[], tree: PaneTree | null): Folded<P>[] {
  const stack = stackOf(panes, tree);
  if (!stack) return panes;
  const { rowPanes, open } = stack;
  const shares = foldRows(open, rowPanes.length - 1 - open);
  const aboveRows = shares.above.reduce((a, b) => a + b, 0);
  // The open row's header line, then its lines, moved to just under the band's upper side.
  const openTop = Math.min(...rowPanes[open].map((p) => p.y));
  const shift = openTop - 1 - aboveRows;
  const openBottom = Math.max(...rowPanes[open].map((p) => p.y + p.height)) - shift;
  const cards = cardsOf(rowPanes.length, open, openBottom);
  const mapped = new Map<PaneId, Folded<P>>();
  rowPanes.forEach((row, k) => {
    if (k === open) {
      for (const p of row) mapped.set(p.tmuxId, shift === 0 ? p : place(p, p.y - shift));
      return;
    }
    for (const [p, fold] of rowFolds(row, cards[k]!))
      mapped.set(p.tmuxId, place(p, fold.row + 1, fold));
  });
  return panes.map((p) => mapped.get(p.tmuxId) ?? p);
}

/** A stack's rows of panes and which is open; null when it is not one in shape. */
function stackOf<P extends Cells>(panes: P[], tree: PaneTree | null) {
  const rows = firstLevelRows(tree);
  if (!rows || !canFold(tree)) return null;
  const byId = new Map(panes.map((p) => [p.tmuxId, p]));
  const rowPanes = rows.map((ids) => ids.flatMap((id) => byId.get(id) ?? []));
  if (rowPanes.some((r) => r.length === 0)) return null;
  const openRows = rowPanes.flatMap((r, k) => (r.some((p) => p.height > 1) ? [k] : []));
  return openRows.length === 1 ? { rowPanes, open: openRows[0] } : null;
}

type Card = Omit<PaneFold, 'half'>;

/**
 * Each of `count` rows' card, `open` the open row's index (no card), the
 * cards under it starting on `openBottom`, the row under its last.
 */
function cardsOf(count: number, open: number, openBottom: number): (Card | null)[] {
  const shares = foldRows(open, count - 1 - open);
  let at = 0;
  return Array.from({ length: count }, (_, k) => {
    if (k === open) {
      at = openBottom;
      return null;
    }
    const rows = k < open ? shares.above[k] : shares.below[k - open - 1];
    const card = { row: at, rows, step: foldStep(Math.abs(k - open) - 1) };
    at += rows;
    return card;
  });
}

/** The panes of a folded row on its card, left to right, each with its side of it. */
const rowFolds = <P extends Cells>(row: P[], card: Card): [P, PaneFold][] =>
  [...row]
    .sort((a, b) => a.x - b.x)
    .map((p, i, byX) => {
      const half = halfOf(i, byX.length);
      return [p, { ...card, ...(half && { half }) }];
    });

/**
 * Where a stack's cards go while a pane is dragged in at `slot` (before the
 * row now there), over panes as `foldStack` drew them: each folded pane's
 * card with one more among them, and the card the new one would take. Null
 * when the window is not a stack in shape.
 */
export function foldRoom<P extends Cells & { fold?: PaneFold }>(
  panes: readonly P[],
  tree: PaneTree | null,
  slot: number,
): { folds: Map<PaneId, PaneFold>; card: Card } | null {
  const rows = firstLevelRows(tree);
  if (!rows) return null;
  const byId = new Map(panes.map((p) => [p.tmuxId, p]));
  const rowPanes = rows.map((ids) => ids.flatMap((id) => byId.get(id) ?? []));
  const open = rowPanes.findIndex((r) => r.length > 0 && r.every((p) => !p.fold));
  if (open < 0 || slot > rows.length || rowPanes.some((r) => r.length === 0)) return null;
  const openBottom = Math.max(...rowPanes[open].map((p) => p.y + p.height));
  const at = (k: number) => (k >= slot ? k + 1 : k);
  const cards = cardsOf(rows.length + 1, at(open), openBottom);
  const folds = new Map<PaneId, PaneFold>();
  rowPanes.forEach((row, k) => {
    if (k === open) return;
    for (const [p, fold] of rowFolds(row, cards[at(k)]!)) folds.set(p.tmuxId, fold);
  });
  return { folds, card: cards[slot]! };
}

interface StackWindow {
  id: string;
  collapsible?: boolean;
  zoomed?: boolean;
  paneTree?: PaneTree | null;
}

/**
 * Every stacked tab's panes mapped to the screen (`foldStack`); a zoomed
 * window is left as tmux has it (the core gives it no extra lines then), and
 * so is every pane of a window that is not a stack.
 */
export function foldStacks<P extends Cells & { windowId: string }>(
  panes: P[],
  windows: readonly StackWindow[],
): Folded<P>[] {
  const stacks = windows.filter((w) => w.collapsible && !w.zoomed && w.paneTree);
  if (stacks.length === 0) return panes;
  const mapped = new Map<PaneId, Folded<P>>();
  for (const w of stacks) {
    const own = panes.filter((p) => p.windowId === w.id);
    for (const p of foldStack(own, w.paneTree ?? null)) mapped.set(p.tmuxId, p);
  }
  return panes.map((p) => mapped.get(p.tmuxId) ?? p);
}
