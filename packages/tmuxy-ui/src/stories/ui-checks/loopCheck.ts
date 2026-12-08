/**
 * What the toolbar's Pause and Speed must do to the looping mocks of a page,
 * all of them at once: 1x and playing at first, 0.25x makes every loop's pass
 * take four times as long, Pause holds every mock still, and Play with 1x
 * sets them going again. The settings reach the page as the toolbar's do:
 * as a globals change announced on the preview's channel, which
 * `.storybook/preview.ts` hands to the mocks. The check announces the change
 * itself rather than asking for it (`UPDATE_GLOBALS`): a globals update
 * re-renders the story while its play function runs, and Storybook then
 * reports the story rendered before the play is over. Speed is read off
 * each timeline's own clock against the frames' timestamps, so a slow
 * machine slows both alike.
 */

import { addons } from 'storybook/preview-api';
import { GLOBALS_UPDATED } from 'storybook/internal/core-events';
import { expect, waitFor } from 'storybook/test';
import { HOLD_MS, START_HOLD_MS, type LoopPlayer } from './motionLoop';
import { getPlayback, PLAYBACK_GLOBALS, type Playback } from './motionPlayback';

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

/** Announces new playback globals as the preview does, and waits for the page to take them. */
export async function setPlayback(next: Playback): Promise<void> {
  const globals = { motionPaused: next.paused, motionSpeed: String(next.speed) };
  addons.getChannel().emit(GLOBALS_UPDATED, { globals, initialGlobals: PLAYBACK_GLOBALS });
  await waitFor(() => expect(getPlayback()).toEqual(next));
}

/** Each loop's clock per ms of the page's own, over a dozen frames, all read on the same frames. */
async function rates(players: LoopPlayer[]): Promise<number[]> {
  const t0 = await frame();
  const c0 = players.map((p) => p.clock);
  let t = t0;
  for (let i = 0; i < 12; i++) t = await frame();
  return players.map((p, i) => (p.clock - c0[i]) / (t - t0));
}

/** What an element and everything in it draws: boxes, opacity, transform and text. */
export const drawn = (root: HTMLElement) =>
  [root, ...root.querySelectorAll<HTMLElement>('*')]
    .map((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return `${r.left},${r.top},${r.width},${r.height},${s.opacity},${s.transform}`;
    })
    .join('|') + root.textContent;

/** Resolves once every one of `els` has been drawn differently on one frame than on the frame before. */
async function allMoving(els: HTMLElement[]): Promise<void> {
  const seen = new Set<HTMLElement>();
  await waitFor(
    async () => {
      const before = els.map(drawn);
      await frame();
      els.forEach((el, i) => drawn(el) !== before[i] && seen.add(el));
      const still = els.length - seen.size;
      expect(still, `${still} of ${els.length} mocks never moved`).toBe(0);
    },
    { timeout: 10000, interval: 0 },
  );
}

/**
 * One pass of a loop, read off its own clock by seeking it (no wait in wall
 * time): it holds where the motion starts for `START_HOLD_MS`, plays the
 * motion, holds the end for `HOLD_MS`, and the next pass begins after
 * exactly those three. `look` is what the mock draws; `ends`, when given, the
 * motion's start and end as its reference timeline draws them.
 */
export function checkPass(
  player: LoopPlayer,
  look: () => string,
  ends?: { from: string; to: string },
): void {
  // What a pass should last; the timeline's own clock must turn to its next
  // pass exactly there.
  const pass = START_HOLD_MS + player.motion + HOLD_MS;
  const seen = (ms: number) => ({ pass: player.at(ms), drawn: look() });
  const start = seen(0);
  if (ends) expect(start.drawn, 'the pass starts where the motion starts').toBe(ends.from);
  for (const ms of [START_HOLD_MS / 2, START_HOLD_MS - 1]) {
    expect(seen(ms), `${ms}ms into the pass, the mock still holds its start`).toEqual(start);
  }
  const end = seen(START_HOLD_MS + player.motion);
  if (ends) expect(end.drawn, 'the motion lands where it ends').toBe(ends.to);
  expect(seen(pass - 1), `the end holds until ${pass}ms, the pass's end`).toEqual(end);
  expect(seen(pass + 1), `the next pass begins at ${pass}ms, at the start`).toEqual({
    ...start,
    pass: 1,
  });
  player.at(0);
  player.resume();
}

/** Every loop put just before its motion, then watched until each has moved. */
async function allPlaying(players: LoopPlayer[], els: HTMLElement[]): Promise<void> {
  players.forEach((p) => p.skipToMotion());
  await allMoving(els);
}

export async function checkPlayback(players: LoopPlayer[], els: HTMLElement[]): Promise<void> {
  expect(getPlayback(), 'the page starts playing at 1x').toEqual({
    paused: PLAYBACK_GLOBALS.motionPaused,
    speed: Number(PLAYBACK_GLOBALS.motionSpeed),
  });
  // A loop attached a moment ago has not ticked yet: its clock starts on a later frame.
  await waitFor(() => expect(players.every((p) => p.clock > 0)).toBe(true));
  await frame();
  const atOne = await rates(players);

  await setPlayback({ paused: false, speed: 0.25 });
  const atQuarter = await rates(players);
  const off = atOne.flatMap((one, i) => {
    const ratio = one / atQuarter[i];
    const pass = players[i].passMs;
    return ratio > 3.4 && ratio < 4.6
      ? []
      : [
          `loop ${i}: a pass takes ${(pass / one).toFixed(0)}ms at 1x and ${(pass / atQuarter[i]).toFixed(0)}ms at 0.25x`,
        ];
  });
  expect(off, off.join('\n')).toEqual([]);

  await setPlayback({ paused: false, speed: 1 });
  await allPlaying(players, els);
  await setPlayback({ paused: true, speed: 1 });
  const held = els.map(drawn);
  await frame();
  await frame();
  const moved = els.filter((el, i) => drawn(el) !== held[i]).length;
  expect(moved, `${moved} of ${els.length} mocks move while paused`).toBe(0);

  await setPlayback({ paused: false, speed: 1 });
  await allPlaying(players, els);
}
