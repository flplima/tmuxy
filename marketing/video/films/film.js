// The 21 second film, as data. Times are in seconds.
//
// What is on the screens leads: the camera frames a part of a screen, and the
// devices only snap in and out between scenes.

export const DURATION = 20.8;

/** [from, clip, where in the clip it starts, speed]. Holds until the next. */
export const LAPTOP_CLIPS = [
  [0, 'needs-you', 1.5, 1.3],
  [1.3, 'needs-you', 9.9, 2.0],
  [3.7, 'needs-you', 14.7, 1.4],
  [5.3, 'preview', 6.6, 2.0],
  [13.3, 'quit', 0, 1.25],
  [15.7, 'quit', 4.7, 1.6],
];
export const PHONE_CLIPS = [
  [8.8, 'phone', 1.0, 1.3],
  [11.2, 'phone', 4.1, 1.4],
];

/** [from, to, words, where] */
export const CAPTIONS = [
  [0.3, 2.9, 'Your agents, in your tmux.'],
  [3.1, 5.1, 'See when one needs you.'],
  [5.5, 8.8, 'Watch the plan change, live.'],
  [9.4, 13.4, 'Answer from\nyour phone.', 'left'],
  [13.7, 15.5, 'Close it.'],
  [15.7, 18.1, "It's still your tmux."],
];

export const TITLE = {
  from: 18.4,
  name: 'tmuxy',
  tagline: "The missing tmux GUI you didn't know you needed",
  link: 'tmuxy.sh',
};

/** Clicks and taps: [time, device, across, down], the last two from 0 to 1. */
export const TAPS = [
  [3.68, 'laptop', 0.128, 0.018],
  [11.03, 'phone', 0.75, 0.425],
  [13.88, 'laptop', 0.019, 0.023],
  [15.28, 'laptop', 0.048, 0.294],
];

// A cue is [time, value, seconds]: at `time`, start going to `value`.

/**
 * Where the camera looks: a point on a device's screen, how many screen widths
 * fit in the frame, and from how far to the side and above, in degrees.
 */
export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.52, wide: 1.5, side: 14, above: 6 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.3, wide: 0.75, side: -4, above: 0 }, 0.8],
  [1.3, { on: 'laptop', x: 0.5, y: 0.45, wide: 1.1, side: 3, above: 0 }, 0.4],
  [1.9, { on: 'laptop', x: 0.22, y: 0.14, wide: 0.55, side: -4, above: 1 }, 0.45],
  [3.75, { on: 'laptop', x: 0.38, y: 0.6, wide: 0.88, side: 3, above: 0 }, 0.45],
  [5.3, { on: 'laptop', x: 0.27, y: 0.42, wide: 0.72, side: -5, above: 1 }, 0.45],
  [7.0, { on: 'laptop', x: 0.74, y: 0.58, wide: 0.82, side: 5, above: 0 }, 0.45],
  [8.95, { on: 'phone', x: 0.1, y: 0.5, wide: 4.3, side: -6, above: 0 }, 0.5],
  [10.0, { on: 'phone', x: 0.08, y: 0.36, wide: 2.4, side: 5, above: 0 }, 0.4],
  [11.6, { on: 'phone', x: 0.08, y: 0.22, wide: 2.4, side: -5, above: 0 }, 0.45],
  [13.45, { on: 'laptop', x: 0.5, y: 0.55, wide: 1.32, side: 3, above: 0 }, 0.5],
  [13.9, { on: 'laptop', x: 0.27, y: 0.26, wide: 0.6, side: -3, above: 0 }, 0.4],
  [15.55, { on: 'laptop', x: 0.32, y: 0.24, wide: 0.66, side: 3, above: 0 }, 0.4],
  [17.0, { on: 'laptop', x: 0.5, y: 0.56, wide: 1.32, side: 0, above: 0 }, 0.45],
  [18.25, { on: 'laptop', x: 0.5, y: 0.48, wide: 4.1, side: 10, above: 4 }, 0.6],
];

/** Degrees the lid is open. */
export const LID = [
  [0, 20],
  [0, 106, 0.6],
  [9.0, 4, 0.35],
  [13.4, 106, 0.5],
];

/** How far the laptop has dropped out of the frame, and the phone risen in. */
export const LAPTOP_DROP = [
  [0, 0.7],
  [0, 0, 0.5],
  [9.0, 3.4, 0.5],
  [13.4, 0, 0.45],
];
export const PHONE_RISE = [
  [0, 0],
  [8.85, 1, 0.45],
  [13.45, 0, 0.35],
];
