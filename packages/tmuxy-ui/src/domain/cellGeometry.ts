/**
 * Pixels to cells: the one place a length is divided by a cell's size
 * (bin/ci/homes.json holds the rest of the UI to it). Pick by what the length
 * is, since the rounding is what differs: an off-by-one between two of these
 * is a grid one row taller than its box, or a click on the neighbouring cell.
 */

/**
 * The whole cells that fit in `px`, which is also the index of the cell an
 * offset of `px` falls in. Rounds down, so a negative offset is a cell before
 * the first.
 */
export function wholeCells(px: number, cellPx: number): number {
  return Math.floor(px / cellPx);
}

/** The whole cells it takes to cover `px`: rounds up, so a part of a cell is a cell. */
export function coveringCells(px: number, cellPx: number): number {
  return Math.ceil(px / cellPx);
}

/** The cell boundary nearest `px`: where a dragged edge or a scroll snaps to. */
export function nearestCells(px: number, cellPx: number): number {
  return Math.round(px / cellPx);
}

/**
 * The cells a movement of `px` has completed, towards zero in either
 * direction: what is left of a cell stays to be added to the next movement.
 */
export function completedCells(px: number, cellPx: number): number {
  return Math.trunc(px / cellPx);
}

/** The place `px` is at, in cells, the fraction kept: what a hit test compares with boxes in cells. */
export function fractionalCells(px: number, cellPx: number): number {
  return px / cellPx;
}
