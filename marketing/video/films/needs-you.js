// Claude Code asks in a tab you're not looking at. The tab and the status line
// light up, one click takes you there, and you answer.

export const DURATION = 7.4;
export const LOOP = 0.5;

export const LAPTOP_CLIPS = [
  [0, 'needs-you', 1.5, 1.3],
  [1.3, 'needs-you', 9.9, 2.0],
  [3.7, 'needs-you', 14.7, 1.2],
  [5.1, 'needs-you', 21.6, 1.2],
];

export const CAPTIONS = [[0.3, 6.7, 'See which agent needs you.']];

export const TAPS = [[3.68, 'laptop', 0.128, 0.018]];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.3, wide: 0.75, side: -4, above: 0 }, 0.5],
  [1.3, { on: 'laptop', x: 0.5, y: 0.45, wide: 1.1, side: 3, above: 0 }, 0.4],
  [2.0, { on: 'laptop', x: 0.22, y: 0.14, wide: 0.55, side: -4, above: 1 }, 0.45],
  [3.75, { on: 'laptop', x: 0.38, y: 0.6, wide: 0.88, side: 3, above: 0 }, 0.45],
  [5.1, { on: 'laptop', x: 0.45, y: 0.5, wide: 0.95, side: -3, above: 0 }, 0.45],
  [6.8, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];
