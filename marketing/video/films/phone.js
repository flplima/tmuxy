// Claude Code is asked on the laptop and answered from the phone: the same
// tmuxy session, in the phone's browser.

export const DURATION = 7.9;
export const LOOP = 0.4;

export const LAPTOP_CLIPS = [[0, 'phone-laptop', 0.8, 1.3]];
export const PHONE_CLIPS = [
  [1.7, 'phone', 0.6, 1.3],
  [4.4, 'phone', 4.1, 1.4],
];

export const CAPTIONS = [[0.3, 7.0, 'Answer from your phone.']];

export const TAPS = [[4.23, 'phone', 0.75, 0.425]];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.32, wide: 0.75, side: -4, above: 0 }, 0.5],
  [1.75, { on: 'phone', x: 0.5, y: 0.28, wide: 1.6, side: -5, above: 0 }, 0.5],
  [2.9, { on: 'phone', x: 0.5, y: 0.4, wide: 1.7, side: 4, above: 0 }, 0.45],
  [4.6, { on: 'phone', x: 0.5, y: 0.26, wide: 1.6, side: -3, above: 0 }, 0.45],
  [7.0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];

export const LID = [
  [0, 106],
  [1.75, 4, 0.35],
  [7.0, 106, 0.5],
];
export const LAPTOP_DROP = [
  [0, 0],
  [1.75, 3.4, 0.5],
  [7.0, 0, 0.45],
];
export const PHONE_RISE = [
  [0, 0],
  [1.6, 1, 0.45],
  [7.0, 0, 0.35],
];
