import { describe, expect, it } from 'vitest';
import {
  arrivingPills,
  initialPresence,
  nextPresence,
  shownFloats,
  type FloatPresence,
} from '../floatPresence';
import type { FloatPaneState } from '../../machines/types/domain';
import type { PaneId, WindowId } from '../../domain/ids';

const float = (id: string, more: Partial<FloatPaneState> = {}): FloatPaneState => ({
  paneId: id as PaneId,
  parentWindowId: '@1' as WindowId,
  width: 400,
  height: 200,
  ...more,
});

const TAB = '@1' as WindowId;
const a = float('%5');
const b = float('%6');

/** What each drawn float plays, by its pane id. */
const motions = (p: FloatPresence) =>
  Object.fromEntries(shownFloats(p).map((s) => [s.float.paneId, s.motion]));

describe('floatPresence', () => {
  it('a float closed fades out where it was, keeping its place in the stack, until it settles', () => {
    const open = initialPresence([a, b], [], TAB);
    expect(motions(open)).toEqual({ '%5': 'appear', '%6': 'appear' });
    const closed = nextPresence(open, [b], [], TAB);
    expect(motions(closed)).toEqual({ '%6': 'appear', '%5': 'leave' });
    expect(shownFloats(closed).find((s) => s.float.paneId === '%5')?.stack).toBe(1);
    expect(arrivingPills(closed).size).toBe(0);
  });

  it('a float minimized shrinks into its pill, which waits for it; back from the pill, it restores', () => {
    const open = initialPresence([a], [], TAB);
    const parked = nextPresence(open, [], [{ ...a, minimized: true }], TAB);
    expect(motions(parked)).toEqual({ '%5': 'minimize' });
    expect([...arrivingPills(parked)]).toEqual(['%5']);
    const landed: FloatPresence = { ...parked, leaving: [] };
    expect(arrivingPills(landed).size).toBe(0);
    const back = nextPresence(landed, [a], [], TAB);
    expect(motions(back)).toEqual({ '%5': 'restore' });
  });

  it('a restore mid-minimize turns the same float round: it stops leaving and restores', () => {
    const parked = nextPresence(
      initialPresence([a], [], TAB),
      [],
      [{ ...a, minimized: true }],
      TAB,
    );
    const back = nextPresence(parked, [a], [], TAB);
    expect(back.leaving).toEqual([]);
    expect(motions(back)).toEqual({ '%5': 'restore' });
  });

  it('a drawer closed goes at once', () => {
    const drawer = float('%7', { drawer: 'left' });
    const closed = nextPresence(initialPresence([drawer], [], TAB), [], [], TAB);
    expect(shownFloats(closed)).toEqual([]);
  });

  it('a tab switch drops every leaving float at once', () => {
    const closing = nextPresence(initialPresence([a], [], TAB), [], [], TAB);
    expect(closing.leaving).toHaveLength(1);
    const away = nextPresence(closing, [], [], '@2' as WindowId);
    expect(shownFloats(away)).toEqual([]);
  });
});
