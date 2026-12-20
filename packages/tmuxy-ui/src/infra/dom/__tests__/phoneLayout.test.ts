import { describe, expect, it } from 'vitest';
import {
  PHONE_COLS,
  PHONE_LANDSCAPE_KEYS,
  PHONE_ROWS,
  PHONE_SIDE_MIN,
  PHONE_STATUS_HEIGHT,
  phoneCell,
  phoneGridSize,
  phoneLandscapeCell,
  phoneStatusHeight,
} from '../phoneLayout';
import { PHONE_CONTAINER_PADDING } from '../../../constants/layout';

/** Under the grid sideways: the status line, the container's padding and the keys' row. */
const CHROME = PHONE_STATUS_HEIGHT + PHONE_CONTAINER_PADDING + PHONE_LANDSCAPE_KEYS;

describe('phoneGridSize', () => {
  it('returns 80 x 24 at the default text size', () => {
    expect(phoneGridSize(15)).toEqual({ cols: PHONE_COLS, rows: PHONE_ROWS });
  });

  it('fits fewer columns and rows as text size grows, enlarging the terminal cell', () => {
    const atDefault = phoneGridSize(15);
    const atLarger = phoneGridSize(18);
    const atMax = phoneGridSize(21);
    expect(atLarger.cols).toBeLessThan(atDefault.cols);
    expect(atMax.cols).toBeLessThan(atLarger.cols);
    expect(atLarger.rows).toBeLessThan(atDefault.rows);
    expect(atMax.rows).toBeLessThan(atLarger.rows);

    const cellDefault = phoneCell(382, 0.6, atDefault.cols);
    const cellLarger = phoneCell(382, 0.6, atLarger.cols);
    const cellMax = phoneCell(382, 0.6, atMax.cols);
    expect(cellLarger.fontSize).toBeGreaterThan(cellDefault.fontSize);
    expect(cellMax.fontSize).toBeGreaterThan(cellLarger.fontSize);
    expect(cellMax.cellWidth * atMax.cols).toBeCloseTo(382, 6);
  });

  it('clamps to readable bounds at extreme sizes', () => {
    expect(phoneGridSize(100)).toEqual({ cols: 40, rows: 12 });
    expect(phoneGridSize(1)).toEqual({ cols: 160, rows: 48 });
  });

  it('enlarges the landscape cell when the grid shrinks for bigger text', () => {
    const normal = phoneLandscapeCell(
      844,
      354,
      0.6,
      true,
      { width: 0, height: 0 },
      phoneGridSize(15),
    );
    const bigger = phoneLandscapeCell(
      844,
      354,
      0.6,
      true,
      { width: 0, height: 0 },
      phoneGridSize(20),
    );
    expect(bigger.fontSize).toBeGreaterThan(normal.fontSize);
    expect(bigger.rowHeight).toBeGreaterThan(normal.rowHeight);
    const grid = phoneGridSize(20);
    const chrome =
      PHONE_CONTAINER_PADDING + PHONE_LANDSCAPE_KEYS + phoneStatusHeight(bigger.fontSize);
    expect(bigger.rowHeight * grid.rows + chrome).toBeLessThanOrEqual(354);
  });
});

describe('phoneCell', () => {
  it('fits 80 columns across a 390px phone, edge to edge', () => {
    // FiraCode advances 0.6px per px of font size.
    const cell = phoneCell(390, 0.6);
    expect(cell.cellWidth).toBeCloseTo(390 / 80, 10);
    expect(cell.fontSize).toBe(8.1);
    expect(cell.rowHeight).toBe(13);
  });

  it('spans the width exactly, at any width', () => {
    // A cell floored to a device pixel left up to a pixel per column unused:
    // on a 3x phone, a 26px band beside the grid.
    for (const width of [300, 351, 366, 390, 412, 590]) {
      expect(phoneCell(width, 0.6).cellWidth * PHONE_COLS).toBeCloseTo(width, 6);
    }
  });

  it('pads the font up to the cell with letter-spacing, never past it', () => {
    const cell = phoneCell(390, 0.6);
    const advance = cell.fontSize * 0.6;
    expect(advance).toBeLessThanOrEqual(cell.cellWidth);
    expect(cell.cellGap).toBeCloseTo(cell.cellWidth - advance, 10);
    expect(cell.cellGap).toBeGreaterThanOrEqual(0);
  });

  it('keeps the terminal row ratio, so a pinch zoom reads true', () => {
    // 15px type on 24px rows on the desktop: 1.6.
    const cell = phoneCell(390, 0.6);
    expect(Math.abs(cell.rowHeight / cell.fontSize - 1.6)).toBeLessThan(0.1);
  });
});

describe('phoneLandscapeCell', () => {
  it('fits 24 rows, the status line and the keys into the height of a phone held sideways', () => {
    const cell = phoneLandscapeCell(844, 390, 0.6);
    expect(cell.rowHeight * 24 + CHROME).toBeLessThanOrEqual(390);
    expect(cell.rowHeight * 24 + CHROME).toBeGreaterThan(390 - 25);
    expect(cell.cellWidth).toBeCloseTo(cell.fontSize * 0.6, 10);
    expect(cell.cellGap).toBe(0);
    // The columns either side keep room for the tree and the side pane.
    expect(844 - cell.cellWidth * PHONE_COLS - 2 * PHONE_CONTAINER_PADDING).toBeGreaterThanOrEqual(
      2 * PHONE_SIDE_MIN,
    );
  });

  it('gives the keys’ height to the grid when there is no key row', () => {
    const withKeys = phoneLandscapeCell(844, 390, 0.6);
    const cell = phoneLandscapeCell(844, 390, 0.6, false);
    expect(cell.rowHeight).toBeGreaterThan(withKeys.rowHeight);
    expect(cell.rowHeight * 24 + CHROME - PHONE_LANDSCAPE_KEYS).toBeLessThanOrEqual(390);
    expect(cell.rowHeight * 24 + CHROME - PHONE_LANDSCAPE_KEYS).toBeGreaterThan(390 - 25);
  });

  it('cuts to the width instead when the height would leave the sides too narrow', () => {
    const cell = phoneLandscapeCell(640, 390, 0.6);
    expect(cell.cellWidth * PHONE_COLS).toBeCloseTo(
      640 - 2 * PHONE_SIDE_MIN - 2 * PHONE_CONTAINER_PADDING,
      6,
    );
    expect(cell.rowHeight * 24 + CHROME).toBeLessThanOrEqual(390);
  });
});

describe('phoneStatusHeight', () => {
  // tmux's status line is drawn in 80% of the terminal's type; a row of a
  // constant 12px cut that type top and bottom on a tablet (820px wide).
  it('holds the status line’s type, from a small phone to a tablet', () => {
    for (const width of [320, 390, 430, 600, 820, 1024]) {
      const { fontSize } = phoneCell(width - 2 * PHONE_CONTAINER_PADDING, 0.6);
      const glyphBox = Math.ceil(fontSize * 0.8 * 1.2);
      expect(phoneStatusHeight(fontSize)).toBeGreaterThanOrEqual(glyphBox);
    }
  });

  it('keeps a phone’s row as it was', () => {
    const { fontSize } = phoneCell(390 - 2 * PHONE_CONTAINER_PADDING, 0.6);
    expect(phoneStatusHeight(fontSize)).toBe(PHONE_STATUS_HEIGHT);
  });

  it('is counted when a tall screen held sideways cuts the cell from its height', () => {
    const cell = phoneLandscapeCell(1600, 790, 0.6);
    const chrome =
      PHONE_CONTAINER_PADDING + PHONE_LANDSCAPE_KEYS + phoneStatusHeight(cell.fontSize);
    expect(cell.cellGap).toBe(0);
    expect(cell.rowHeight * 24 + chrome).toBeLessThanOrEqual(790);
  });
});
