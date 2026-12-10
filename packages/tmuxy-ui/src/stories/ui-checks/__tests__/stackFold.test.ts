import { describe, expect, it } from 'vitest';
import { FOLD_ROWS, foldRows, foldStep, MAX_EDGES } from '../stackFold';

const sum = (rows: number[]) => rows.reduce((a, b) => a + b, 0);

describe('foldRows', () => {
  it('gives the folded cards exactly two rows, however many there are', () => {
    for (let above = 0; above <= 9; above++) {
      for (let below = 0; below <= 9; below++) {
        if (above + below === 0) continue;
        const { above: a, below: b } = foldRows(above, below);
        expect(a).toHaveLength(above);
        expect(b).toHaveLength(below);
        expect(sum([...a, ...b])).toBe(FOLD_ROWS);
      }
    }
  });

  it('gives no rows when nothing is folded', () => {
    expect(foldRows(0, 0)).toEqual({ above: [], below: [] });
  });

  it('gives a lone folded card both rows', () => {
    expect(foldRows(1, 0).above).toEqual([2]);
    expect(foldRows(0, 1).below).toEqual([2]);
  });

  it('keeps the order: the nearest card is next to the open row, the edges further out', () => {
    expect(foldRows(3, 0).above).toEqual([0.375, 0.375, 1.25]);
    expect(foldRows(0, 3).below).toEqual([1.25, 0.375, 0.375]);
  });

  it('draws the nearest card largest, with room for its header', () => {
    for (let n = 2; n <= 9; n++) {
      const rows = foldRows(n, 0).above;
      const nearest = rows[rows.length - 1];
      expect(nearest).toBeGreaterThanOrEqual(1);
      for (const r of rows.slice(0, -1)) expect(r).toBeLessThan(nearest);
    }
  });

  it('shares five folded cards as one card of a row and a quarter and four edges of 3/16', () => {
    expect(foldRows(5, 0).above).toEqual([0.1875, 0.1875, 0.1875, 0.1875, 1.25]);
  });

  it('tucks the cards past the last edge behind it', () => {
    const rows = foldRows(MAX_EDGES + 3, 0).above;
    expect(rows.slice(0, 2)).toEqual([0, 0]);
    expect(rows.filter((r) => r > 0)).toHaveLength(MAX_EDGES + 1);
  });

  it('gives each side one row when cards are folded above and below the open row', () => {
    expect(foldRows(1, 1)).toEqual({ above: [1], below: [1] });
    expect(foldRows(3, 2)).toEqual({ above: [0, 0, 1], below: [1, 0] });
  });
});

describe('foldStep', () => {
  it('counts the nearest card as one step back, and stops at the last edge', () => {
    expect([0, 1, 2, 4, 7].map(foldStep)).toEqual([1, 2, 3, 5, 5]);
  });
});
