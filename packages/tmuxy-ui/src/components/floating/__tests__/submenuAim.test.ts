import { describe, expect, it } from 'vitest';
import { headsFor } from '../submenuAim';

/** A submenu to the right, its top level with the entry that opened it. */
const right = { left: 200, right: 400, top: 0, bottom: 200 };
/** The same one opened to the left, for a menu at the window's right edge. */
const left = { left: 0, right: 200, top: 0, bottom: 200 };

describe('headsFor', () => {
  it.each([
    ['slanting down to a lower entry', { x: 100, y: 10 }, { x: 110, y: 22 }, right, true],
    ['straight across', { x: 100, y: 10 }, { x: 104, y: 10 }, right, true],
    ['straight down the menu', { x: 100, y: 10 }, { x: 100, y: 40 }, right, false],
    ['down, too steep to reach it', { x: 100, y: 10 }, { x: 102, y: 40 }, right, false],
    ['away from it', { x: 100, y: 10 }, { x: 90, y: 12 }, right, false],
    ['slanting down to one on the left', { x: 300, y: 10 }, { x: 290, y: 22 }, left, true],
    ['away from one on the left', { x: 300, y: 10 }, { x: 310, y: 22 }, left, false],
  ])('%s', (_, from, to, box, heads) => {
    expect(headsFor(from, to, box)).toBe(heads);
  });
});
