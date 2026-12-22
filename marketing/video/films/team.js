// Claude Code's agent team: the lead starts two teammates, and its tmux
// teammate mode gives each one a real pane, which tmuxy draws.

export const DURATION = 8.0;
export const LOOP = 0.5;
// The panes all scroll at once: fewer frames and colours keep it small.
export const GIF = { fps: 12, colors: 96 };

export const LAPTOP_CLIPS = [
  [0, 'team', 3.0, 1.5],
  [1.0, 'team', 10.0, 1.2],
  [3.4, 'team', 18.0, 3.0],
];

export const CAPTIONS = [[0.3, 7.3, 'Agent teams, a pane each.']];

export const CAMERA = [
  [0, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }],
  [0.1, { on: 'laptop', x: 0.36, y: 0.3, wide: 0.75, side: -4, above: 0 }, 0.5],
  [1.9, { on: 'laptop', x: 0.56, y: 0.44, wide: 1.08, side: 4, above: 0 }, 0.5],
  [4.6, { on: 'laptop', x: 0.5, y: 0.47, wide: 1.12, side: -3, above: 0 }, 0.5],
  [7.4, { on: 'laptop', x: 0.5, y: 0.5, wide: 1.32, side: 3, above: 0 }, 0.5],
];
