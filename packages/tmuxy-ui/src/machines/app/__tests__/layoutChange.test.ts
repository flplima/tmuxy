/**
 * Which geometry changes glide: a resize, a stack row and a swap do; a split
 * or a kill has its own morph; a burst mid-change and a held resize are drawn
 * as they come.
 */

import { describe, it, expect } from 'vitest';
import { pid } from '../../../test/wire';
import { animatesGeometry, samePanes } from '../layoutChange';
import type { PaneId } from '../../../domain/ids';

const pane = (tmuxId: PaneId, x: number, y: number, width: number, height: number) => ({
  tmuxId,
  x,
  y,
  width,
  height,
});

const QUIET = { quiet: true, held: false };

describe('animatesGeometry', () => {
  it('glides a swap: the same two boxes, held by the other pane', () => {
    const before = [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)];
    const after = [pane(pid('%0'), 41, 0, 39, 20), pane(pid('%1'), 0, 0, 40, 20)];
    expect(animatesGeometry(before, after, QUIET)).toBe(true);
  });

  it('glides a resize: the boxes themselves changed', () => {
    const before = [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)];
    const after = [pane(pid('%0'), 0, 0, 50, 20), pane(pid('%1'), 51, 0, 29, 20)];
    expect(animatesGeometry(before, after, QUIET)).toBe(true);
  });

  it('glides a stack opening a row', () => {
    const before = [
      pane(pid('%0'), 0, 0, 80, 20),
      pane(pid('%1'), 0, 21, 80, 1),
      pane(pid('%2'), 0, 23, 80, 1),
    ];
    const after = [
      pane(pid('%0'), 0, 0, 80, 1),
      pane(pid('%1'), 0, 2, 80, 19),
      pane(pid('%2'), 0, 22, 80, 1),
    ];
    expect(animatesGeometry(before, after, QUIET)).toBe(true);
  });

  it('leaves a split or a kill to its own morph', () => {
    const before = [pane(pid('%0'), 0, 0, 80, 20)];
    const after = [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)];
    expect(animatesGeometry(before, after, QUIET)).toBe(false);
    expect(animatesGeometry(after, before, QUIET)).toBe(false);
  });

  it('does not glide what did not move, a burst mid-change, or a held resize', () => {
    const before = [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)];
    const after = [pane(pid('%0'), 41, 0, 39, 20), pane(pid('%1'), 0, 0, 40, 20)];
    expect(animatesGeometry(before, before, QUIET)).toBe(false);
    expect(animatesGeometry(before, after, { quiet: false, held: false })).toBe(false);
    expect(animatesGeometry(before, after, { quiet: true, held: true })).toBe(false);
  });
});

describe('samePanes', () => {
  it('is true when the same ids are present, whatever their boxes', () => {
    const before = [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)];
    const after = [pane(pid('%1'), 0, 0, 50, 20), pane(pid('%0'), 51, 0, 29, 20)];
    expect(samePanes(before, after)).toBe(true);
  });

  it('is false across a split or a kill', () => {
    expect(samePanes([pane(pid('%0'), 0, 0, 80, 20)], [])).toBe(false);
    expect(
      samePanes(
        [pane(pid('%0'), 0, 0, 80, 20)],
        [pane(pid('%0'), 0, 0, 40, 20), pane(pid('%1'), 41, 0, 39, 20)],
      ),
    ).toBe(false);
  });

  it('is false when one pane was replaced by another of the same count', () => {
    expect(samePanes([pane(pid('%0'), 0, 0, 80, 20)], [pane(pid('%9'), 0, 0, 80, 20)])).toBe(false);
  });
});
