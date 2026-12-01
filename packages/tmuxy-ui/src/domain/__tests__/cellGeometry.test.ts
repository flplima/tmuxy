import { describe, expect, it } from 'vitest';
import { completedCells, nearestCells, wholeCells } from '../cellGeometry';

describe('pixels to cells', () => {
  it('differs only in how part of a cell is rounded', () => {
    const cell = 10;
    expect([25, -25].map((px) => wholeCells(px, cell))).toEqual([2, -3]);
    expect([26, -26].map((px) => nearestCells(px, cell))).toEqual([3, -3]);
    expect([29, -29].map((px) => completedCells(px, cell))).toEqual([2, -2]);
  });
});
