import { STAYS } from '../layoutDrag';
import { describe, expect, it } from 'vitest';
import { PaneId } from '../ids';
import { viewOfDrawing } from '../layoutDrawing';
import { drawPanes, layoutViewOf } from '../layoutViews';
import { lookClasses, lookStyle } from '../paneLook';
import type { Drawing } from '../wireDrawing';

const id = (n: number) => PaneId.make(`%${n}`);
const pane = (n: number, x: number, y: number, height: number) => ({
  tmuxId: id(n),
  windowId: '@1',
  x,
  y,
  width: 39,
  height,
});

/** One pane beside a column of two, the first of them a card. */
const PANES = [pane(1, 0, 1, 23), pane(2, 41, 1, 11), pane(3, 41, 13, 11)];
const cells = (y: number, height: number) => ({ x: 41, y, width: 39, height });
const DRAWING: Drawing = {
  looks: {
    2: { box: cells(0, 1.5), inset: { left: 12, right: 0 }, opacity: 0.5, card: true },
    3: { at: { x: 41, y: 2 } },
  },
  motion: { ms: 150, curve: [0.2, 0, 0, 1] },
  drags: [
    { panes: [2], not: [0, 1] },
    { panes: [3], not: [1, 2] },
  ],
  slots: [
    { place: 0, over: cells(0, 6), along: [2], edge: 'top' },
    { place: 2, over: cells(6, 18), along: [3], edge: 'bottom' },
  ],
};
const WINDOW = { id: '@1', paneTree: id(1), drawing: DRAWING };

describe('a tab its layout draws', () => {
  it('has each pane where the drawing says, and the others where tmux has them', () => {
    const [first, card, moved] = drawPanes(PANES, [WINDOW]);
    expect(first).toBe(PANES[0]);
    expect(card.look).toMatchObject({
      box: cells(0, 1.5),
      opacity: 0.5,
      className: 'pane-stack-card',
    });
    expect([moved.x, moved.y, moved.look]).toEqual([41, 2, undefined]);
  });

  it('has a side with no inset meet its neighbour, as any pane does', () => {
    const card = drawPanes(PANES, [WINDOW])[1];
    const style = lookStyle(card.look!, 24);
    expect(style).toMatchObject({ '--look-left': '12px', '--look-opacity': 0.5 });
    expect(style).not.toHaveProperty('--look-right');
  });

  it('shows of each card what the ones in front of it leave', () => {
    const card = (y: number) => ({ box: { x: 0, y, width: 80, height: 22 }, card: true });
    const drawing: Drawing = {
      // The last is the lower pane of a card split in two: under the open pane.
      looks: { 1: card(0), 2: card(0), 3: card(0.75), 4: { at: { x: 0, y: 3 } }, 5: card(11) },
    };
    const looks = viewOfDrawing(drawing).looks(PANES, null)!;
    expect([1, 2, 3, 4, 5].map((n) => looks.get(id(n))?.shown)).toEqual([
      0.75,
      0.75,
      1.25,
      undefined,
      0,
    ]);
    expect(lookStyle(looks.get(id(3))!, 24)).toEqual({
      '--look-covered': '498px',
      '--look-depth': 75,
    });
    expect(lookClasses(looks.get(id(1))!)).toContain('pane-look-edge');
    expect(lookClasses(looks.get(id(3))!)).not.toContain('pane-look-edge');
    expect(lookClasses(looks.get(id(3))!)).toContain('pane-look-cut');
  });

  it('is drawn as tmux has it while zoomed', () => {
    expect(layoutViewOf({ ...WINDOW, zoomed: true })).toBeNull();
    expect(drawPanes(PANES, [{ ...WINDOW, zoomed: true }])).toEqual(PANES);
  });

  it('moves on the clock the drawing names', () => {
    expect(viewOfDrawing(DRAWING).motion).toEqual({
      ms: 150,
      curve: 'cubic-bezier(0.2, 0, 0, 1)',
    });
  });

  it('has a pane dropped at the slot under the pointer, and left alone where that changes nothing', () => {
    const { lifts, drop } = viewOfDrawing(DRAWING).drag!;
    const scene = (n: number) => ({ panes: PANES, tree: null, dragged: id(n) });
    expect(lifts(scene(3))).toEqual([id(3)]);
    expect(lifts(scene(1))).toBeNull();
    expect(drop(scene(3), { x: 50, y: 3 })).toEqual({
      place: 0,
      line: { along: [id(2)], edge: 'top' },
    });
    expect(drop(scene(2), { x: 50, y: 3 })).toBe(STAYS);
    expect(drop(scene(3), { x: 5, y: 3 })).toBeNull();
  });
});
