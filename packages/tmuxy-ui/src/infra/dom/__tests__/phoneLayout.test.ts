import { describe, expect, it } from 'vitest';
import {
  PHONE_BOTTOM_FRACTION,
  PHONE_BOTTOM_MAX,
  PHONE_BOTTOM_MIN,
  PHONE_COLS,
  PHONE_LANDSCAPE_KEYS,
  PHONE_PORTRAIT_KEYS,
  PHONE_ROWS,
  PHONE_SIDE_MIN,
  PHONE_STATUS_HEIGHT,
  phoneCell,
  phoneGridSize,
  phoneLandscapeCell,
  phonePortraitRows,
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

describe('phonePortraitRows', () => {
  const STRIP = 30;
  const geometry = (width: number, height: number, fontPx = 15, keyRow = true, roomHeight = 0) => {
    const bodyHeight = height - STRIP;
    const grid = phoneGridSize(fontPx);
    const cell = phoneCell(width - 2 * PHONE_CONTAINER_PADDING, 0.6, grid.cols);
    const rows = phonePortraitRows(bodyHeight, cell, keyRow, roomHeight);
    const status = phoneStatusHeight(cell.fontSize);
    const ptyHeight = rows * cell.rowHeight + PHONE_CONTAINER_PADDING + roomHeight + status;
    const keys = keyRow ? PHONE_PORTRAIT_KEYS : 0;
    const lowerHeight = bodyHeight - ptyHeight - keys;
    return { grid, cell, rows, ptyHeight, lowerHeight, bodyHeight };
  };

  it('gives a 390x844 phone most of the screen while keeping a compact bottom sheet', () => {
    const g = geometry(390, 844);
    expect(g.rows).toBeGreaterThanOrEqual(38);
    expect(g.rows).toBeLessThanOrEqual(44);
    expect(g.ptyHeight / 844).toBeGreaterThan(0.55);
    expect(g.lowerHeight).toBeGreaterThanOrEqual(PHONE_BOTTOM_MIN);
    expect(g.lowerHeight / 844).toBeLessThan(0.32);
    expect(g.cell.cellWidth * g.grid.cols).toBeCloseTo(390 - 2 * PHONE_CONTAINER_PADDING, 6);
  });

  it('keeps the bottom sheet at least PHONE_BOTTOM_MIN on a shorter 375x667 phone', () => {
    const g = geometry(375, 667);
    expect(g.rows).toBeGreaterThanOrEqual(30);
    expect(g.ptyHeight / 667).toBeGreaterThan(0.55);
    expect(g.lowerHeight).toBeGreaterThanOrEqual(PHONE_BOTTOM_MIN);
    expect(g.lowerHeight).toBeLessThan(PHONE_BOTTOM_MIN + g.cell.rowHeight);
  });

  it('scales cleanly on a taller 430x932 phone', () => {
    const g = geometry(430, 932);
    const reserve = Math.round(g.bodyHeight * PHONE_BOTTOM_FRACTION);
    expect(g.rows).toBeGreaterThanOrEqual(38);
    expect(g.ptyHeight / 932).toBeGreaterThan(0.58);
    expect(g.lowerHeight).toBeGreaterThanOrEqual(reserve);
    expect(g.lowerHeight).toBeLessThan(reserve + g.cell.rowHeight);
  });

  it('caps the bottom sheet reserve at PHONE_BOTTOM_MAX on an 820x1180 tablet upright', () => {
    const g = geometry(820, 1180);
    expect(g.rows).toBeGreaterThanOrEqual(28);
    expect(g.ptyHeight / 1180).toBeGreaterThan(0.65);
    expect(g.lowerHeight).toBeGreaterThanOrEqual(PHONE_BOTTOM_MAX);
    expect(g.lowerHeight).toBeLessThan(PHONE_BOTTOM_MAX + g.cell.rowHeight);
  });

  it('clamps rows on very short or very tall screens', () => {
    const cell = phoneCell(382, 0.6);
    expect(phonePortraitRows(300, cell)).toBe(12);
    expect(phonePortraitRows(2000, { fontSize: 6, rowHeight: 10 })).toBe(64);
    expect(phonePortraitRows(0, cell)).toBe(PHONE_ROWS);
    expect(phonePortraitRows(814, { fontSize: 8, rowHeight: 0 })).toBe(PHONE_ROWS);
  });

  it('fits fewer rows as terminal text grows, preserving the bottom sheet height', () => {
    const normal = geometry(390, 844, 15);
    const bigger = geometry(390, 844, 20);
    expect(bigger.rows).toBeLessThan(normal.rows);
    expect(bigger.cell.rowHeight).toBeGreaterThan(normal.cell.rowHeight);
    expect(bigger.lowerHeight).toBeGreaterThanOrEqual(
      Math.round(bigger.bodyHeight * PHONE_BOTTOM_FRACTION),
    );
  });

  it('gives the key row height to the terminal when the key row is empty', () => {
    const withKeys = geometry(390, 844, 15, true);
    const withoutKeys = geometry(390, 844, 15, false);
    expect(withoutKeys.rows).toBeGreaterThan(withKeys.rows);
    expect(withoutKeys.lowerHeight).toBeGreaterThanOrEqual(PHONE_BOTTOM_MIN);
  });

  it('accounts for vertical theme padding room', () => {
    const plain = geometry(390, 844, 15, true, 0);
    const padded = geometry(390, 844, 15, true, 32);
    expect(padded.rows).toBeLessThan(plain.rows);
    expect(padded.lowerHeight).toBeGreaterThanOrEqual(
      Math.round(padded.bodyHeight * PHONE_BOTTOM_FRACTION),
    );
  });
});
