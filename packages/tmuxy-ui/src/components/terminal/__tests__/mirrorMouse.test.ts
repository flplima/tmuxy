import { describe, expect, it } from 'vitest';
import { clientToCell } from '../paneMouseHelpers';
import { mirrorCell, mirrorScale } from '../../../domain/paneMirror';

/** A grid element whose box starts at (`left`, `top`) in the page. */
function gridAt(left: number, top: number): HTMLDivElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ left, top, right: 0, bottom: 0 }) as DOMRect;
  return el;
}

describe('a click on a stand-in', () => {
  it('lands on the cell of the source’s grid drawn under the pointer', () => {
    const grid = { charWidth: 9, charHeight: 24, cellGap: 0, fontSize: 15 };
    // An 80x24 slot drawing a 160x48 source: every cell is half the grid's.
    const cell = mirrorCell(grid, mirrorScale({ cols: 80, rows: 24 }, { cols: 160, rows: 48 }), 1);
    expect(cell).toMatchObject({ cellWidth: 4, lineHeight: 12 });
    const el = gridAt(100, 50);
    const at = (x: number, y: number) =>
      clientToCell(
        { clientX: 100 + x, clientY: 50 + y },
        el,
        null,
        cell.cellWidth,
        cell.lineHeight,
      );
    expect(at(0, 0)).toEqual({ x: 0, y: 0 });
    // Pixel 81 across is the stand-in's column 9, the source's column 20.
    expect(at(81, 0)).toEqual({ x: 20, y: 0 });
    // The drawing's far corner is the source's: its cells are snapped down
    // to whole pixels, so the drawing ends inside the slot.
    expect(at(160 * 4 - 1, 48 * 12 - 1)).toEqual({ x: 159, y: 47 });
  });
});
