// The film, as data: what each screen shows and when, the captions, and where
// the camera and the devices are. Times are in seconds.

export const DURATION = 40;

/** Each entry holds until the next one. `null` is a dark screen. */
export const LAPTOP_SCREEN = [
  [0, 'agent-typing'],
  [2.2, 'agent-working'],
  [5, 'agent-asks'],
  [8.6, 'agent-approved'],
  [9.8, 'agent-done'],
  [11, 'plan-open'],
  [13.2, 'plan-asks'],
  [14.6, 'plan-updated'],
  [27, 'quit-running'],
  [28.6, 'quit-menu'],
  [29.8, 'quit-gone'],
  [30.6, 'quit-typed'],
  [31.8, 'quit-attached'],
];

export const PHONE_SCREEN = [
  [0, null],
  [18.6, 'phone-work'],
  [20.6, 'phone-asks'],
  [24.2, 'phone-answered'],
  [27.4, null],
];

export const CAPTIONS = [
  [0.4, 3.8, 'Your agents, in your tmux.'],
  [4.4, 10.6, 'See which one needs you.'],
  [11.4, 16.6, 'Plans, images and pages beside the shell.'],
  [18.4, 26.4, 'Leave the desk. Answer from your phone.'],
  [27.6, 34.6, "Close it. It's still your tmux."],
];

export const TITLE = {
  from: 35.8,
  name: 'tmuxy',
  tagline: "The missing tmux GUI you didn't know you needed",
  link: 'tmuxy.sh',
};

/** Keyframes: [time, value]. Between two, the value eases in and out. */
export const TRACKS = {
  camera: [
    [0, [1.5, 2.2, 7.2]],
    [4, [0.7, 1.7, 5.0]],
    [5.6, [-0.3, 1.3, 2.75]],
    [10.6, [-0.2, 1.28, 2.6]],
    [12.2, [0.75, 1.4, 2.7]],
    [16.6, [0.65, 1.38, 2.6]],
    [19, [1.0, 1.5, 5.4]],
    [21, [1.1, 1.2, 4.35]],
    [26.4, [1.1, 1.17, 4.2]],
    [28.4, [0.1, 1.4, 3.65]],
    [34.6, [0.0, 1.38, 3.5]],
    [37, [0.7, 1.9, 7.4]],
    [40, [0.5, 1.9, 7.2]],
  ],
  target: [
    [0, [0, 0.95, 0]],
    [4, [0, 1.0, 0]],
    [5.6, [-0.12, 1.02, -0.75]],
    [10.6, [-0.12, 1.02, -0.75]],
    [12.2, [0.16, 1.04, -0.75]],
    [16.6, [0.16, 1.04, -0.75]],
    [19, [0.9, 0.95, 0]],
    [21, [1.2, 0.82, 0.9]],
    [26.4, [1.2, 0.82, 0.9]],
    [28.4, [0, 0.98, -0.75]],
    [34.6, [0, 0.98, -0.75]],
    [37, [0.45, 1.55, 0]],
    [40, [0.45, 1.55, 0]],
  ],
  /** Degrees the lid is open: 0 is shut. */
  lid: [
    [0, 80],
    [1.8, 106],
    [17, 106],
    [19, 42],
    [26.2, 42],
    [27.6, 106],
    [40, 106],
  ],
  phone: [
    [0, [1.95, -2.2, 1.0]],
    [17.4, [1.95, -2.2, 1.0]],
    [19.6, [1.55, 1.05, 1.0]],
    [26.4, [1.55, 1.05, 1.0]],
    [28.2, [2.75, 0.9, 0.2]],
    [34.8, [2.75, 0.9, 0.2]],
    [37, [2.45, 0.92, 0.5]],
    [40, [2.45, 0.92, 0.5]],
  ],
  /** Degrees the phone is turned around its upright axis. */
  phoneTurn: [
    [0, -70],
    [17.4, -70],
    [19.8, -8],
    [26.4, -3],
    [28.2, -24],
    [40, -20],
  ],
};

const ease = (x) => x * x * x * (x * (6 * x - 15) + 10);

/** The value of a track at `t`: a number, or an array of them. */
export function at(track, t) {
  const next = track.findIndex(([time]) => time > t);
  if (next === 0) return track[0][1];
  if (next === -1) return track[track.length - 1][1];
  const [t0, a] = track[next - 1];
  const [t1, b] = track[next];
  const k = ease((t - t0) / (t1 - t0));
  return Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
}

/** What a screen shows at `t`. */
export const screenAt = (list, t) =>
  list.reduce((now, [time, name]) => (time <= t ? name : now), null);

/** Every still the film uses. */
export const STILLS = [...LAPTOP_SCREEN, ...PHONE_SCREEN].map(([, name]) => name).filter(Boolean);
