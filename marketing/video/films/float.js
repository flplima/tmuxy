// A picture drawn in a pane, then a floating pane over it.

export const DURATION = 7.3;
export const LOOP = 0.5;

export const LAPTOP_CLIPS = [
  [0, 'float', 0.3, 1.6],
  [2.6, 'float', 4.3, 2.0],
  [4.2, 'float', 8.1, 1.6],
];

export const CAPTIONS = [[0.3, 6.6, 'Pictures and floats, in your panes.']];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.74, y: 0.32, wide: 0.7, side: -4, above: 0 }, 0.5],
  [2.5, { on: 'laptop', x: 0.5, y: 0.48, wide: 1.15, side: 3, above: 0 }, 0.45],
  [4.2, { on: 'laptop', x: 0.5, y: 0.5, wide: 0.85, side: -3, above: 0 }, 0.45],
  [6.7, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];
