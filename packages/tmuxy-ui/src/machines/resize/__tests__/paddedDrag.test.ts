/**
 * A divider drag under a theme's inner padding (domain/paneSlack.ts): the
 * pointer's pixels become the cell delta whose divider is drawn nearest the
 * pointer, so the divider stays under it the whole drag.
 *
 * The slack is shared between a split's panes in proportion to their cells,
 * so in a nested layout one cell moves the divider by more (or less) than one
 * cell's width. Each row below is checked against where the divider is drawn
 * (`slackDividerBox` over the preview's panes), at every delta the drag allows.
 */

import { describe, it, expect } from 'vitest';
import { pid, wid } from '../../../test/wire';
import { dragCells, paddedEdgeOffsets, resizedBand, resizeLimits } from '../limits';
import { centeringOffset, gridExtent, gridPixelSize } from '../../../domain/paneGeometry';
import { gridSlack, slackDividerBox } from '../../../domain/paneSlack';
import { nearestCells } from '../../../domain/cellGeometry';
import type { PaneCellBox, ResizeHandle } from '../../types/domain';
import type { PaneId, WindowId } from '../../../domain/ids';
import type { PaneTree } from '../../../domain/wire';

type Pane = PaneCellBox & { tmuxId: PaneId; windowId: WindowId };

const pane = (id: string, x: number, y: number, width: number, height: number): Pane => ({
  tmuxId: pid(id),
  windowId: wid('@1'),
  x,
  y,
  width,
  height,
});

const split = (vertical: boolean, ...children: PaneTree[]): PaneTree => ({ vertical, children });

/** Two panes side by side. */
const SIDE_BY_SIDE = [pane('%0', 0, 1, 40, 23), pane('%1', 41, 1, 39, 23)];
const SIDE_BY_SIDE_TREE = split(false, pid('%0'), pid('%1'));

/** Four panes across the top, two across the bottom: the bottom row has slack to share. */
const FOUR_OVER_TWO = [
  pane('%0', 0, 1, 19, 11),
  pane('%1', 20, 1, 19, 11),
  pane('%2', 40, 1, 19, 11),
  pane('%3', 60, 1, 20, 11),
  pane('%4', 0, 13, 49, 11),
  pane('%5', 50, 13, 30, 11),
];
const FOUR_OVER_TWO_TREE = split(
  true,
  split(false, pid('%0'), pid('%1'), pid('%2'), pid('%3')),
  split(false, pid('%4'), pid('%5')),
);

/** Four panes stacked on the left, two on the right: the right column has slack to share. */
const FOUR_BESIDE_TWO = [
  pane('%0', 0, 1, 39, 4),
  pane('%1', 0, 6, 39, 4),
  pane('%2', 0, 11, 39, 6),
  pane('%3', 0, 18, 39, 6),
  pane('%4', 40, 1, 40, 11),
  pane('%5', 40, 13, 40, 11),
];
const FOUR_BESIDE_TWO_TREE = split(
  false,
  split(true, pid('%0'), pid('%1'), pid('%2'), pid('%3')),
  split(true, pid('%4'), pid('%5')),
);

const CONTAINER_WIDTH = 1000;
const THICKNESS = 8;

/** Where the divider on `paneId`'s `handle` edge is drawn once the drag has moved `delta` cells. */
function drawnDivider(
  panes: Pane[],
  tree: PaneTree | null,
  paneId: PaneId,
  handle: ResizeHandle,
  delta: number,
  padding: number,
  charWidth: number,
  charHeight: number,
): number {
  const geometry = Object.fromEntries(panes.map((p) => [p.tmuxId, p]));
  const band = resizedBand(geometry, paneId, handle, delta);
  const shown = panes.map((p) => ({ ...p, ...(band[p.tmuxId] ?? {}) }));
  const slack = gridSlack(shown, padding, tree);
  const extent = gridExtent(shown, null, { cols: 0, rows: 0 });
  const grid = gridPixelSize(extent.cols, extent.rows, charWidth, charHeight, slack);
  const offset = centeringOffset(CONTAINER_WIDTH, grid.width);
  const dragged = shown.find((p) => p.tmuxId === paneId)!;
  const vertical = handle === 'e';
  const box = slackDividerBox(
    vertical
      ? {
          orientation: 'v',
          axisPos: dragged.x + dragged.width,
          start: dragged.y,
          end: dragged.y + dragged.height,
        }
      : {
          orientation: 'h',
          axisPos: dragged.y + dragged.height,
          start: dragged.x,
          end: dragged.x + dragged.width,
        },
    shown,
    slack,
    charWidth,
    charHeight,
    offset,
    THICKNESS,
  );
  return vertical ? box.left + box.width / 2 : box.top + box.height / 2;
}

describe('a divider drag under a theme padding', () => {
  const cases: Array<{
    name: string;
    panes: Pane[];
    tree: PaneTree | null;
    paneId: string;
    handle: ResizeHandle;
    padding: number;
    charWidth: number;
    charHeight: number;
    /** Whether whole cells alone would leave the divider off the pointer somewhere. */
    cellsDrift: boolean;
  }> = [
    {
      name: 'two panes side by side, charmmy',
      panes: SIDE_BY_SIDE,
      tree: SIDE_BY_SIDE_TREE,
      paneId: '%0',
      handle: 'e',
      padding: 8,
      charWidth: 9,
      charHeight: 20,
      cellsDrift: false,
    },
    {
      name: 'the bottom row of four over two, charmmy',
      panes: FOUR_OVER_TWO,
      tree: FOUR_OVER_TWO_TREE,
      paneId: '%4',
      handle: 'e',
      padding: 8,
      charWidth: 8.4,
      charHeight: 19,
      cellsDrift: true,
    },
    {
      name: 'the bottom row of four over two, lisa',
      panes: FOUR_OVER_TWO,
      tree: FOUR_OVER_TWO_TREE,
      paneId: '%4',
      handle: 'e',
      padding: 6,
      charWidth: 9,
      charHeight: 20,
      cellsDrift: true,
    },
    {
      name: 'the bottom row of four over two, no split tree known',
      panes: FOUR_OVER_TWO,
      tree: null,
      paneId: '%4',
      handle: 'e',
      padding: 8,
      charWidth: 8.4,
      charHeight: 19,
      cellsDrift: true,
    },
    {
      name: 'the right column of four beside two, charmmy',
      panes: FOUR_BESIDE_TWO,
      tree: FOUR_BESIDE_TWO_TREE,
      paneId: '%4',
      handle: 's',
      padding: 8,
      charWidth: 8.4,
      charHeight: 19,
      cellsDrift: true,
    },
    {
      name: 'the right column of four beside two, lisa',
      panes: FOUR_BESIDE_TWO,
      tree: FOUR_BESIDE_TWO_TREE,
      paneId: '%4',
      handle: 's',
      padding: 6,
      charWidth: 9,
      charHeight: 24,
      // Rows tall enough that whole cells stay within half a row.
      cellsDrift: false,
    },
  ];

  it.each(cases)(
    '$name: a pointer on the divider drawn at any delta reads as that delta',
    ({ panes, tree, paneId, handle, padding, charWidth, charHeight, cellsDrift }) => {
      const id = pid(paneId);
      const geometry = Object.fromEntries(panes.map((p) => [p.tmuxId, p]));
      const limits = resizeLimits(geometry, id, handle);
      const edgeOffsets = paddedEdgeOffsets(
        panes,
        geometry,
        id,
        handle,
        limits,
        padding,
        tree,
        charWidth,
        charHeight,
      );
      const at = (delta: number) =>
        drawnDivider(panes, tree, id, handle, delta, padding, charWidth, charHeight);
      const start = at(0);
      const cellPx = handle === 'e' ? charWidth : charHeight;
      let drifted = false;
      for (let delta = limits.min; delta <= limits.max; delta++) {
        const moved = at(delta) - start;
        const pixelDelta = handle === 'e' ? { x: moved, y: 0 } : { x: 0, y: moved };
        const read = dragCells({ handle, pixelDelta, limits, edgeOffsets }, charWidth, charHeight);
        expect({ delta, read }).toEqual({ delta, read: delta });
        if (nearestCells(moved, cellPx) !== delta) drifted = true;
      }
      expect(drifted).toBe(cellsDrift);
    },
  );

  // Along tmux's own splits the slack is shared the same way all drag long:
  // each cell moves the divider by about a cell, so it is never more than
  // half a step from the pointer. Along the geometry's splits it regroups when
  // the dragged edge lines up with another split's, and the cards jump.
  it.each(cases.filter((c) => c.tree !== null))(
    '$name: each cell moves the divider by about a cell',
    ({ panes, tree, paneId, handle, padding, charWidth, charHeight }) => {
      const id = pid(paneId);
      const geometry = Object.fromEntries(panes.map((p) => [p.tmuxId, p]));
      const limits = resizeLimits(geometry, id, handle);
      const cellPx = handle === 'e' ? charWidth : charHeight;
      for (let delta = limits.min; delta < limits.max; delta++) {
        const step =
          drawnDivider(panes, tree, id, handle, delta + 1, padding, charWidth, charHeight) -
          drawnDivider(panes, tree, id, handle, delta, padding, charWidth, charHeight);
        expect({ delta, step: Math.abs(step - cellPx) <= cellPx / 4 }).toEqual({
          delta,
          step: true,
        });
      }
    },
  );

  it.each([
    { handle: 'e' as const, pixelDelta: { x: 31, y: 0 }, cells: 3 },
    { handle: 's' as const, pixelDelta: { x: 0, y: -47 }, cells: -2 },
  ])('with no padding reads whole cells ($handle)', ({ handle, pixelDelta, cells }) => {
    const geometry = Object.fromEntries(SIDE_BY_SIDE.map((p) => [p.tmuxId, p]));
    const limits = { min: -9, max: 8 };
    const edgeOffsets = paddedEdgeOffsets(
      SIDE_BY_SIDE,
      geometry,
      pid('%0'),
      handle,
      limits,
      0,
      SIDE_BY_SIDE_TREE,
      10,
      20,
    );
    expect(edgeOffsets).toBeNull();
    expect(dragCells({ handle, pixelDelta, limits, edgeOffsets }, 10, 20)).toBe(cells);
  });
});
