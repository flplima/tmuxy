import { describe, expect, it } from 'vitest';
import { pageFor } from '../fitPage';

const WATCH = 186 / 208;

describe('pageFor', () => {
  it('is as wide as an app the screen can hold at that width', () => {
    expect(pageFor({ width: 924, height: 793 }, WATCH)).toEqual({
      width: 924,
      height: 826,
      lead: 355,
    });
  });

  it('is wider than an app too tall for the screen, so all its rows still fit', () => {
    const page = pageFor({ width: 500, height: 1000 }, WATCH);
    expect(page.width).toBeGreaterThan(1000);
    expect(page.height).toBeGreaterThanOrEqual(1000);
  });
});
