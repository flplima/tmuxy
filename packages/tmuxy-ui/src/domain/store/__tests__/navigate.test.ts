import { describe, it, expect } from 'vitest';
import { TmuxOp } from '../../commands';
import { gid, pid, wirePane, wireSession, wireWindow } from '../../../test/wire';
import { predictNavigate } from '../navigate';
import { FOCUS_STAYS } from '../predict';
import { transformServerState } from '../snapshot';

type Direction = 'L' | 'R' | 'U' | 'D';

/** `%0` on the left at full height; `%1` over `%2` on the right. 80x24. */
const GRID = {
  '%0': { x: 0, y: 0, width: 40, height: 24 },
  '%1': { x: 41, y: 0, width: 39, height: 12 },
  '%2': { x: 41, y: 13, width: 39, height: 11 },
} as const;
type Pane = keyof typeof GRID;

interface Setup {
  zoomed?: boolean;
  /** `active` is this member of a group of three. */
  member?: 0 | 1 | 2;
  recent?: Pane[];
  /** How far down the panes start, under a border row on top. */
  top?: number;
  /** The zoom is predicted: the pane has its size, the window not its flag. */
  covers?: boolean;
}

/** Where the prediction takes the focus: a pane, `stays`, or `unknown`. */
function goes(active: Pane, direction: Direction, script: boolean, setup: Setup = {}) {
  const group = gid('g1');
  const panes = Object.entries(GRID).map(([id, box]) => {
    const full = setup.covers && id === active ? { x: 0, y: 0, width: 80, height: 24 } : box;
    return wirePane({
      tmux_id: pid(id),
      active: id === active,
      ...full,
      y: full.y + (setup.top ?? 0),
      ...(setup.member !== undefined && id === active
        ? { group_id: group, group_pos: setup.member }
        : {}),
    });
  });
  const others = setup.member === undefined ? [] : [0, 1, 2].filter((n) => n !== setup.member);
  const hidden = others.map((n) =>
    wirePane({ tmux_id: pid(`%${10 + n}`), window_id: '@9', group_id: group, group_pos: n }),
  );
  const state = wireSession({
    panes: [...panes, ...hidden],
    windows: [wireWindow({ zoomed: setup.zoomed ?? false })],
    active_pane_id: pid(active),
  });
  const snapshot = transformServerState(state);
  const result = predictNavigate(TmuxOp.Navigate({ direction, script }), snapshot, {
    defaultShell: 'bash',
    paneActivationOrder: (setup.recent ?? []).map(pid),
  });
  if (result === null) return 'unknown';
  return result === FOCUS_STAYS ? 'stays' : result.patch(snapshot).activePaneId;
}

describe('where a move to the next pane is predicted to land', () => {
  it('goes to the neighbour, the most recently used of several', () => {
    expect(goes('%1', 'D', true)).toBe('%2');
    expect(goes('%2', 'L', true)).toBe('%0');
    expect(goes('%0', 'R', true)).toBe('%1');
    expect(goes('%0', 'R', true, { recent: ['%2', '%1'] })).toBe('%2');
  });

  it('goes around at an edge, as tmux does, but for the nav keys sideways', () => {
    for (const top of [0, 1]) {
      expect(goes('%1', 'U', true, { top })).toBe('%2');
      expect(goes('%2', 'D', true, { top })).toBe('%1');
      expect(goes('%0', 'L', false, { top, recent: ['%2'] })).toBe('%2');
      expect(goes('%1', 'R', false, { top })).toBe('%0');
      expect(goes('%0', 'L', true, { top })).toBe('stays');
      expect(goes('%1', 'R', true, { top })).toBe('stays');
      expect(goes('%0', 'U', true, { top })).toBe('stays');
      expect(goes('%0', 'D', false, { top })).toBe('stays');
    }
  });

  it('says it does not know under a zoom, whose layout it cannot see', () => {
    for (const zoom of [{ zoomed: true, covers: true }, { covers: true }]) {
      expect(goes('%1', 'U', true, zoom)).toBe('unknown');
      expect(goes('%1', 'L', false, zoom)).toBe('unknown');
      expect(goes('%1', 'L', true, zoom)).toBe('stays');
    }
  });

  it('says it does not know where a nav key steps to another member of the group', () => {
    expect(goes('%1', 'R', true, { member: 1 })).toBe('unknown');
    expect(goes('%1', 'R', true, { member: 2 })).toBe('stays');
    expect(goes('%0', 'L', true, { member: 1 })).toBe('unknown');
    expect(goes('%0', 'L', true, { member: 0 })).toBe('stays');
  });
});
