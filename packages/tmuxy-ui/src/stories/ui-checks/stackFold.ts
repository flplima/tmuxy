/**
 * The proposed fold area of a stack: every folded row of a tab shares the
 * same two rows of height, however many there are, and the open row keeps
 * the rest (the tab's rows minus two). The folded rows are cards behind the
 * open one: the nearest has its header (one row) and a quarter of what is
 * left; the others share the other three quarters as thin edges, the
 * furthest at the outer side. With folded rows on both sides of the open
 * one, each side has one row: its nearest card's header, the others tucked
 * behind it.
 */

/** The rows of height every folded row of a stack shares. */
export const FOLD_ROWS = 2;

/** How many cards behind the nearest show an edge; any further are tucked behind the last. */
export const MAX_EDGES = 4;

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

/** A card's step back from the open row: 1 for the nearest, at most `MAX_EDGES + 1`. */
export const foldStep = (fromNearest: number) => Math.min(fromNearest, MAX_EDGES) + 1;
