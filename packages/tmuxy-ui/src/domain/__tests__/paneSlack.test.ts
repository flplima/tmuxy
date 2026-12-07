import { describe, expect, it } from 'vitest';
import { gridSlack, NO_SLACK, paddingRoom, slackCells, type SlackPane } from '../paneSlack';
import { PaneId } from '../ids';
import type { PaneTree } from '../wire';
import { paneBox } from '../paneGeometry';

const CW = 9;
const CH = 24;
const PAD = 6;

const pane = (tmuxId: string, x: number, y: number, width: number, height: number): SlackPane => ({
  tmuxId,
  x,
  y,
  width,
  height,
});

/** Three panes across over one: the brief's layout, 80 columns, 23 rows. */
const THREE_OVER_ONE = [
  pane('%1', 0, 1, 26, 10),
  pane('%2', 27, 1, 26, 10),
  pane('%3', 54, 1, 26, 10),
  pane('%4', 0, 12, 80, 12),
];

/** A column of two beside one tall pane. */
const COLUMN_BESIDE_ONE = [
  pane('%1', 0, 1, 40, 11),
  pane('%2', 0, 13, 40, 11),
  pane('%3', 41, 1, 39, 23),
];

/** A narrow pane beside two wide ones: each still gets its two paddings. */
const NARROW_ONE = [pane('%1', 0, 1, 2, 23), pane('%2', 3, 1, 60, 23), pane('%3', 64, 1, 16, 23)];

/** Three across over two of unequal width: the bottom row's spare room goes by cells. */
const UNEVEN_ROWS = [
  pane('%1', 0, 1, 26, 10),
  pane('%2', 27, 1, 26, 10),
  pane('%3', 54, 1, 26, 10),
  pane('%4', 0, 12, 10, 12),
  pane('%5', 11, 12, 69, 12),
];

/** A zoomed pane spans the grid over the others' old boxes. */
const ZOOMED = [pane('%1', 0, 1, 80, 23), pane('%2', 41, 1, 39, 23)];

describe('gridSlack', () => {
  it('is nothing with no padding, and the boxes are the cells', () => {
    expect(gridSlack(THREE_OVER_ONE, 0)).toBe(NO_SLACK);
    const box = paneBox(THREE_OVER_ONE[0], CW, CH, 0, 0, NO_SLACK.panes.get('%1'));
    expect(box).toEqual(paneBox(THREE_OVER_ONE[0], CW, CH));
  });

  it.each([
    // name, panes, grid extra (w, h), each pane's [beforeX, extraX, beforeY, extraY]
    ['one pane', [pane('%1', 0, 1, 80, 23)], [12, 12], { '%1': [0, 12, 0, 12] }],
    [
      'three across over one',
      THREE_OVER_ONE,
      [36, 24],
      {
        '%1': [0, 12, 0, 12],
        '%2': [12, 12, 0, 12],
        '%3': [24, 12, 0, 12],
        '%4': [0, 36, 12, 12],
      },
    ],
    [
      'a column of two beside one',
      COLUMN_BESIDE_ONE,
      [24, 24],
      { '%1': [0, 12, 0, 12], '%2': [0, 12, 12, 12], '%3': [12, 12, 0, 24] },
    ],
    [
      'a narrow pane beside wide ones',
      NARROW_ONE,
      [36, 12],
      { '%1': [0, 12, 0, 12], '%2': [12, 12, 0, 12], '%3': [24, 12, 0, 12] },
    ],
    [
      'three across over two uneven',
      UNEVEN_ROWS,
      [36, 24],
      {
        '%1': [0, 12, 0, 12],
        '%2': [12, 12, 0, 12],
        '%3': [24, 12, 0, 12],
        // 12 spare pixels, 10:69 by cells.
        '%4': [0, 14, 12, 12],
        '%5': [14, 22, 12, 12],
      },
    ],
    ['a zoomed pane', ZOOMED, [12, 12], { '%1': [0, 12, 0, 12], '%2': [0, 12, 0, 12] }],
  ] as const)('%s', (_, panes, [width, height], expected) => {
    const slack = gridSlack(panes, PAD);
    expect({ width: slack.width, height: slack.height }).toEqual({ width, height });
    const got = Object.fromEntries(
      [...slack.panes].map(([id, s]) => [id, [s.beforeX, s.extraX, s.beforeY, s.extraY]]),
    );
    expect(got).toEqual(expected);
  });

  it.each([
    ['three across over one', THREE_OVER_ONE],
    ['a column of two beside one', COLUMN_BESIDE_ONE],
    ['a narrow pane beside wide ones', NARROW_ONE],
    ['three across over two uneven', UNEVEN_ROWS],
  ] as const)('%s: cards tile edge to edge, fill the grid, and centre their text', (_, panes) => {
    const slack = gridSlack(panes, PAD);
    const cols = Math.max(...panes.map((p) => p.x + p.width));
    const rows = Math.max(...panes.map((p) => p.y + p.height));
    const boxes = panes.map((p) => ({
      p,
      s: slack.panes.get(p.tmuxId)!,
      b: paneBox(p, CW, CH, 0, 0, slack.panes.get(p.tmuxId)),
    }));
    for (const { p, s, b } of boxes) {
      // At least a padding each side, on each axis.
      expect(s.extraX).toBeGreaterThanOrEqual(2 * PAD);
      expect(s.extraY).toBeGreaterThanOrEqual(2 * PAD);
      // The outer edges are the grid's.
      if (p.x === 0) expect(b.left).toBe(-CW / 2);
      if (p.x + p.width === cols) expect(b.left + b.width).toBe((cols + 0.5) * CW + slack.width);
      if (p.y + p.height === rows) expect(b.top + b.height).toBe(rows * CH + slack.height);
      // The text: the card less half a cell each side, then the slack
      // split evenly, is the pane's cells exactly.
      const textLeft = b.left + CW / 2 + s.extraX / 2;
      const textRight = b.left + b.width - CW / 2 - s.extraX / 2;
      expect(textRight - textLeft).toBe(p.width * CW);
      expect(textLeft - b.left).toBe(b.left + b.width - textRight);
      // Each neighbour's card starts where this one ends.
      for (const other of boxes) {
        const beside =
          other.p.x === p.x + p.width + 1 &&
          other.p.y < p.y + p.height &&
          p.y < other.p.y + other.p.height;
        if (beside) expect(other.b.left).toBe(b.left + b.width);
        const below =
          other.p.y === p.y + p.height + 1 &&
          other.p.x < p.x + p.width &&
          p.x < other.p.x + other.p.width;
        if (below) expect(other.b.top).toBe(b.top + b.height);
      }
    }
  });

  // Three across over two whose bottom divider sits one column short of the
  // top row's second one: no column separates both rows, so they stay rows.
  // Read as columns, the bottom-left card ran on to the top row's divider.
  const OFF_BY_ONE = [
    pane('%1', 0, 1, 26, 10),
    pane('%2', 27, 1, 26, 10),
    pane('%3', 54, 1, 26, 10),
    pane('%4', 0, 12, 52, 12),
    pane('%5', 53, 12, 27, 12),
  ];
  const ROWS: PaneTree = {
    vertical: true,
    children: [
      { vertical: false, children: [PaneId.make('%1'), PaneId.make('%2'), PaneId.make('%3')] },
      { vertical: false, children: [PaneId.make('%4'), PaneId.make('%5')] },
    ],
  };

  it('keeps two rows whose dividers are one column apart as rows', () => {
    expect(gridSlack(OFF_BY_ONE, PAD)).toEqual(gridSlack(OFF_BY_ONE, PAD, ROWS));
  });

  // Lined up exactly, the geometry alone reads columns; tmux's tree still
  // says rows, and a divider dragged across the line moves no other card.
  it('shares along tmux’s split tree when it names the panes', () => {
    const lined = OFF_BY_ONE.map((p) =>
      p.tmuxId === '%4' ? { ...p, width: 53 } : p.tmuxId === '%5' ? { ...p, x: 54, width: 26 } : p,
    );
    const byTree = gridSlack(lined, PAD, ROWS);
    const before = gridSlack(OFF_BY_ONE, PAD, ROWS);
    expect(byTree.panes.get('%1')).toEqual(before.panes.get('%1'));
    expect(byTree.panes.get('%4')!.extraX).toBeCloseTo(before.panes.get('%4')!.extraX, -1);
    expect(gridSlack(lined, PAD).panes.get('%4')).not.toEqual(byTree.panes.get('%4'));
    // A tree that names other panes is not this window's: the geometry decides.
    const other: PaneTree = { vertical: false, children: [PaneId.make('%1'), PaneId.make('%9')] };
    expect(gridSlack(lined, PAD, other)).toEqual(gridSlack(lined, PAD));
  });
});

describe('paddingRoom', () => {
  // Three across over one, as tmux's split tree has it.
  const tree: PaneTree = {
    vertical: true,
    children: [
      { vertical: false, children: ['%0', '%2', '%3'].map((id) => PaneId.make(id)) },
      PaneId.make('%1'),
    ],
  };
  const zoomed = [pane('%0', 0, 1, 80, 23), ...THREE_OVER_ONE.slice(1)];

  it.each([
    ['no padding', THREE_OVER_ONE, tree, 0, { width: 0, height: 0 }],
    ['the split tree', THREE_OVER_ONE, tree, PAD, { width: 36, height: 24 }],
    // Zoomed, the geometry has a hole where the zoomed pane was; the tree does not.
    ['the split tree, zoomed', zoomed, tree, PAD, { width: 36, height: 24 }],
    ['the geometry, with no tree', THREE_OVER_ONE, null, PAD, { width: 36, height: 24 }],
  ] as const)('from %s', (_, panes, from, padding, room) => {
    const { width, height } = paddingRoom(panes, from, padding);
    expect({ width, height }).toEqual(room);
  });
});

describe('slackCells', () => {
  it.each([
    [
      { width: 0, height: 0 },
      { cols: 0, rows: 0 },
    ],
    [
      { width: 36, height: 24 },
      { cols: 4, rows: 1 },
    ],
    [
      { width: 37, height: 25 },
      { cols: 5, rows: 2 },
    ],
  ])('%o takes %o', (slack, cells) => {
    expect(slackCells(slack, CW, CH)).toEqual(cells);
  });
});
