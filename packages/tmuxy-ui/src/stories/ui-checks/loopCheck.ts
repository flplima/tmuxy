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
import type { LoopPlayer } from './motionLoop';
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
const drawn = (root: HTMLElement) =>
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
  await allMoving(els);
  await setPlayback({ paused: true, speed: 1 });
  const held = els.map(drawn);
  await frame();
  await frame();
  const moved = els.filter((el, i) => drawn(el) !== held[i]).length;
  expect(moved, `${moved} of ${els.length} mocks move while paused`).toBe(0);

  await setPlayback({ paused: false, speed: 1 });
  await allMoving(els);
}
