import { describe, it, expect } from 'vitest';
import { rectOverlapArea, findEnterFromBox, splitEdgeBox } from '../paneTransitions';
import type { PaneBox } from '../../domain/paneGeometry';

const box = (left: number, top: number, width: number, height: number): PaneBox => ({
  left,
  top,
  width,
  height,
});

describe('rectOverlapArea', () => {
  it('returns the intersection area of overlapping rects', () => {
    expect(rectOverlapArea(box(0, 0, 100, 100), box(50, 50, 100, 100))).toBe(2500);
  });

  it('returns 0 for disjoint and edge-touching rects', () => {
    expect(rectOverlapArea(box(0, 0, 100, 100), box(200, 0, 50, 50))).toBe(0);
    expect(rectOverlapArea(box(0, 0, 100, 100), box(100, 0, 50, 100))).toBe(0);
  });
});

describe('findEnterFromBox', () => {
  it("opens a split to the right from the source's right edge (side by side)", () => {
    // Pane A was full width (0..800), split: A now left half, B right half.
    const aOld = box(0, 0, 800, 600);
    const aNew = box(0, 0, 400, 600);
    const bNew = box(400, 0, 400, 600);
    const prev = new Map([['A', aOld]]);
    const curr = new Map([
      ['A', aNew],
      ['B', bNew],
    ]);
    expect(findEnterFromBox(bNew, prev, curr)).toEqual(box(800, 0, 0, 600));
  });

  it("opens a split below from the source's bottom edge (stacked)", () => {
    const aOld = box(0, 0, 800, 600);
    const aNew = box(0, 0, 800, 300);
    const bNew = box(0, 300, 800, 300);
    const prev = new Map([['A', aOld]]);
    const curr = new Map([
      ['A', aNew],
      ['B', bNew],
    ]);
    expect(findEnterFromBox(bNew, prev, curr)).toEqual(box(0, 600, 800, 0));
  });

  it('picks the source among multiple panes, ignoring unchanged ones', () => {
    // Two columns; the right one (A) splits into A + B stacked.
    const leftCol = box(0, 0, 400, 600);
    const aOld = box(400, 0, 400, 600);
    const aNew = box(400, 0, 400, 300);
    const bNew = box(400, 300, 400, 300);
    const prev = new Map([
      ['L', leftCol],
      ['A', aOld],
    ]);
    const curr = new Map([
      ['L', leftCol],
      ['A', aNew],
      ['B', bNew],
    ]);
    expect(findEnterFromBox(bNew, prev, curr)).toEqual(box(400, 600, 400, 0));
  });

  it('opens from the edge where the source is drawn while it still morphs', () => {
    // A is mid-shrink from 800 to 400 (drawn 600 wide) when it splits again.
    const aOld = box(0, 0, 400, 600);
    const aNew = box(0, 0, 200, 600);
    const bNew = box(200, 0, 200, 600);
    const prev = new Map([['A', aOld]]);
    const curr = new Map([
      ['A', aNew],
      ['B', bNew],
    ]);
    const drawn = (key: string) => (key === 'A' ? box(0, 0, 600, 600) : null);
    expect(findEnterFromBox(bNew, prev, curr, drawn)).toEqual(box(600, 0, 0, 600));
  });

  it('returns null when no surviving pane changed (new window pane)', () => {
    const only = box(0, 0, 800, 600);
    const prev = new Map([['A', only]]);
    const curr = new Map([
      ['A', only],
      ['B', box(0, 0, 800, 600)],
    ]);
    expect(findEnterFromBox(box(0, 0, 800, 600), prev, curr)).toBeNull();
  });

  it('rejects candidates overlapping less than half the new box', () => {
    // A pane elsewhere resized slightly but barely overlaps the new pane.
    const cOld = box(0, 0, 220, 600);
    const cNew = box(0, 0, 200, 600);
    const bNew = box(200, 0, 600, 600);
    const prev = new Map([['C', cOld]]);
    const curr = new Map([
      ['C', cNew],
      ['B', bNew],
    ]);
    expect(findEnterFromBox(bNew, prev, curr)).toBeNull();
  });
});

describe('splitEdgeBox', () => {
  const source = box(100, 50, 400, 300);

  it('is the left edge for a split to the left', () => {
    expect(splitEdgeBox(box(100, 50, 200, 300), source, box(300, 50, 200, 300))).toEqual(
      box(100, 50, 0, 300),
    );
  });

  it('is the top edge for a split above', () => {
    expect(splitEdgeBox(box(100, 50, 400, 150), source, box(100, 200, 400, 150))).toEqual(
      box(100, 50, 400, 0),
    );
  });
});
