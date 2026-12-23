// The README's hero: one tmuxy session on a laptop and a phone, side by side.
// Both clips are one take on one clock, so the two screens are cut alike and
// stay in sync. The camera holds still. No captions.

export const DURATION = 13.8;
export const LOOP = 0.5;

// [from, second of the take, speed]
const TAKE = [
  [0, 0.4, 1.2],
  // Claude's edit, approved on the phone, then the next one on the laptop.
  [3.2, 10, 1.4],
  // Its third question is left out: straight to what it says at the end.
  [8.5, 22.6, 1.4],
  // The other tab, picked on the phone.
  [11, 26, 1.2],
];
const on = (clip) => TAKE.map(([from, start, speed]) => [from, clip, start, speed]);
export const LAPTOP_CLIPS = on('sync-laptop');
export const PHONE_CLIPS = on('sync-phone');

export const TAPS = [
  [5, 'phone', 0.75, 0.382],
  [11.25, 'phone', 0.39, 0.022],
];

export const CAMERA = [[0, { on: 'laptop', x: 0.7, y: 0.58, wide: 1.68, side: 0, above: 0 }]];
export const PHONE_RISE = [[0, 1]];
export const PHONE_STAND = { at: [1.98, 1.44, -0.37], lean: 16, turn: -8 };

// A still camera changes few pixels, so the GIF can be larger than the others.
export const GIF = { fps: 15, colors: 240 };
