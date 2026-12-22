// The README's hero: Claude Code asks on the laptop and is answered from the
// phone, the same tmuxy session in the phone's browser. No captions.

export const DURATION = 11.2;
export const LOOP = 0.5;

export const LAPTOP_CLIPS = [
  [0, 'phone-laptop', 0.3, 1.2],
  // Back to where it started, so the loop meets its first frame.
  [9.6, 'phone-laptop', 0.3, 1.2],
];
export const PHONE_CLIPS = [
  [3.4, 'phone', 1.6, 1.0],
  [5.9, 'phone', 4.0, 1.6],
];

export const TAPS = [[5.65, 'phone', 0.75, 0.425]];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.32, wide: 0.75, side: -4, above: 0 }, 0.6],
  [2.2, { on: 'laptop', x: 0.4, y: 0.5, wide: 0.9, side: 3, above: 0 }, 0.5],
  [3.45, { on: 'phone', x: 0.5, y: 0.28, wide: 1.6, side: -5, above: 0 }, 0.5],
  [4.4, { on: 'phone', x: 0.5, y: 0.4, wide: 1.7, side: 4, above: 0 }, 0.45],
  [6.2, { on: 'phone', x: 0.5, y: 0.26, wide: 1.6, side: -3, above: 0 }, 0.45],
  [9.6, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];

export const LID = [
  [0, 106],
  [3.45, 4, 0.35],
  [9.6, 106, 0.5],
];
export const LAPTOP_DROP = [
  [0, 0],
  [3.45, 3.4, 0.5],
  [9.6, 0, 0.45],
];
export const PHONE_RISE = [
  [0, 0],
  [3.3, 1, 0.45],
  [9.6, 0, 0.35],
];

// Longer than the others: fewer frames keep it small.
export const GIF = { fps: 12, colors: 112 };
