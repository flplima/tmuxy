import { describe, expect, it } from 'vitest';
import {
  mirrorCell,
  mirrorScale,
  mirrorSourceOf,
  mirrorStandInOf,
  throughMirror,
  withMirrorLabels,
} from '../paneMirror';
import { modelPane } from '../../test/model';
import { pid, wid } from '../../test/wire';

const STAND_IN = pid('%9');
const SOURCE = pid('%5');
const standIn = modelPane(STAND_IN, wid('@0'), { paneMirror: SOURCE, command: 'sleep' });
const source = modelPane(SOURCE, wid('@3'), { command: 'htop', title: 'htop - load' });

describe('which pane a stand-in draws', () => {
  it('draws the pane its tag names, and that pane is reached through it', () => {
    const panes = [standIn, source];
    expect(mirrorSourceOf(panes, STAND_IN)).toBe(SOURCE);
    expect(mirrorStandInOf(panes, SOURCE)).toBe(STAND_IN);
    expect(throughMirror(panes, STAND_IN)).toBe(SOURCE);
    expect(throughMirror(panes, SOURCE)).toBe(SOURCE);
  });

  it('draws itself when the tag is unset, names itself, a gone pane or another mirror', () => {
    const plain = modelPane(STAND_IN, wid('@0'));
    expect(mirrorSourceOf([plain, source], STAND_IN)).toBeNull();
    const self = modelPane(STAND_IN, wid('@0'), { paneMirror: STAND_IN });
    expect(mirrorSourceOf([self], STAND_IN)).toBeNull();
    expect(mirrorSourceOf([standIn], STAND_IN)).toBeNull();
    // A cycle: each names the other, so neither is drawn through the other.
    const back = modelPane(SOURCE, wid('@3'), { paneMirror: STAND_IN });
    expect(mirrorSourceOf([standIn, back], STAND_IN)).toBeNull();
    expect(mirrorSourceOf([standIn, back], SOURCE)).toBeNull();
    expect(mirrorStandInOf([standIn, back], SOURCE)).toBeNull();
  });

  it('a stand-in reads as its source’s program, and keeps its object while that holds', () => {
    const panes = [standIn, source];
    const shown = withMirrorLabels(panes);
    expect(shown[0]).toMatchObject({ tmuxId: STAND_IN, command: 'htop', title: 'htop - load' });
    expect(shown[1]).toBe(source);
    expect(withMirrorLabels(panes)[0]).toBe(shown[0]);
    expect(withMirrorLabels([modelPane(STAND_IN, wid('@0')), source])[0].command).toBe('bash');
  });
});

describe('the scale a source is drawn at', () => {
  it('is the largest that fits the whole grid in the slot, never above 1', () => {
    expect(mirrorScale({ cols: 80, rows: 24 }, { cols: 160, rows: 48 })).toBe(0.5);
    expect(mirrorScale({ cols: 80, rows: 24 }, { cols: 160, rows: 24 })).toBe(0.5);
    expect(mirrorScale({ cols: 80, rows: 12 }, { cols: 80, rows: 48 })).toBe(0.25);
    expect(mirrorScale({ cols: 80, rows: 24 }, { cols: 40, rows: 10 })).toBe(1);
    expect(mirrorScale({ cols: 80, rows: 24 }, { cols: 0, rows: 0 })).toBe(1);
  });

  it('gives a cell whose grid never comes out wider or taller than the slot', () => {
    const grid = { charWidth: 9, charHeight: 24, cellGap: 0.2, fontSize: 15 };
    for (const dpr of [1, 1.25, 2]) {
      for (const [slot, drawn] of [
        [
          { cols: 80, rows: 24 },
          { cols: 160, rows: 48 },
        ],
        [
          { cols: 57, rows: 19 },
          { cols: 203, rows: 61 },
        ],
        [
          { cols: 120, rows: 40 },
          { cols: 121, rows: 41 },
        ],
      ] as const) {
        const scale = mirrorScale(slot, drawn);
        const cell = mirrorCell(grid, scale, dpr);
        expect(drawn.cols * cell.cellWidth).toBeLessThanOrEqual(slot.cols * grid.charWidth);
        expect(drawn.rows * cell.lineHeight).toBeLessThanOrEqual(slot.rows * grid.charHeight);
        // Whole device pixels, so the grid stays crisp.
        expect(Number.isInteger(Math.round(cell.cellWidth * dpr * 1e6) / 1e6)).toBe(true);
        expect(Number.isInteger(cell.lineHeight)).toBe(true);
        expect(cell.fontSize).toBeCloseTo(15 * scale);
        // The glyph advance plus the gap is the cell.
        expect((grid.charWidth - grid.cellGap) * scale + cell.cellGap).toBeCloseTo(cell.cellWidth);
      }
    }
  });

  it('at full size is the grid’s own cell', () => {
    const grid = { charWidth: 9, charHeight: 24, cellGap: 0.2, fontSize: 15 };
    expect(mirrorCell(grid, 1, 2)).toEqual({
      fontSize: 15,
      cellWidth: 9,
      cellGap: 0.2,
      lineHeight: 24,
    });
  });
});
