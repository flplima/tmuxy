// Quit tmuxy, attach with plain tmux, and the panes are still running.
// The clip is cut from the proof take (marketing/proof).

export const DURATION = 7.6;
export const LOOP = 0.5;

export const LAPTOP_CLIPS = [
  [0, 'quit', 0, 1.25],
  [2.35, 'quit', 4.7, 1.6],
];

export const CAPTIONS = [
  [0.25, 2.2, 'Quit tmuxy.'],
  [2.6, 7.0, 'Your panes are still there.'],
];

export const TAPS = [
  [0.58, 'laptop', 0.019, 0.023],
  [1.98, 'laptop', 0.048, 0.294],
];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.55, wide: 1.32, side: 3, above: 0 }],
  [0.3, { on: 'laptop', x: 0.27, y: 0.26, wide: 0.6, side: -3, above: 0 }, 0.4],
  [2.3, { on: 'laptop', x: 0.32, y: 0.24, wide: 0.66, side: 3, above: 0 }, 0.4],
  [4.3, { on: 'laptop', x: 0.5, y: 0.56, wide: 1.32, side: 0, above: 0 }, 0.45],
  [6.9, { on: 'laptop', x: 0.5, y: 0.55, wide: 1.32, side: 3, above: 0 }, 0.5],
];
