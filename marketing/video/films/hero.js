// The README's hero: Claude Code asks on the laptop and is answered from the
// phone, the same tmuxy session in the phone's browser. No captions.

export const DURATION = 12.6;
export const LOOP = 0.5;

export const LAPTOP_CLIPS = [
  [0, 'phone-laptop', 0.3, 1.4],
  // Claude's question, with the edit it wants to make.
  [2.1, 'phone-laptop', 9.6, 1.6],
  // Back to where it started, so the loop meets its first frame.
  [11, 'phone-laptop', 0.3, 1.4],
];
export const PHONE_CLIPS = [
  [4.8, 'phone', 0.2, 1.0],
  // Claude asks twice more in the take: go to its last run of the tests.
  [6.9, 'phone', 11.6, 1.6],
];

export const TAPS = [[6.4, 'phone', 0.75, 0.425]];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.68, wide: 0.75, side: -4, above: 0 }, 0.6],
  [2.1, { on: 'laptop', x: 0.42, y: 0.55, wide: 0.92, side: 3, above: 0 }, 0.5],
  [4.85, { on: 'phone', x: 0.5, y: 0.28, wide: 1.6, side: -5, above: 0 }, 0.5],
  [5.7, { on: 'phone', x: 0.5, y: 0.34, wide: 1.6, side: 4, above: 0 }, 0.45],
  [7.2, { on: 'phone', x: 0.5, y: 0.26, wide: 1.6, side: -3, above: 0 }, 0.45],
  [11, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];

export const LID = [
  [0, 106],
  [4.85, 4, 0.35],
  [11, 106, 0.5],
];
export const LAPTOP_DROP = [
  [0, 0],
  [4.85, 3.4, 0.5],
  [11, 0, 0.45],
];
export const PHONE_RISE = [
  [0, 0],
  [4.7, 1, 0.45],
  [11, 0, 0.35],
];

// Longer than the others: fewer frames keep it small.
export const GIF = { fps: 12, colors: 112 };
