/**
 * What the loop's controls must do, through their buttons: 1x is the speed
 * at first, Pause holds the mock still, and 0.25x makes a pass take four
 * times as long. Speed is read off the timeline's own clock against the
 * frames' timestamps, so a slow machine slows both alike.
 */

import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { LoopPlayer } from './motionLoop';

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

/** The loop's clock per ms of the page's own, over a dozen frames. */
async function rate(player: LoopPlayer): Promise<number> {
  const t0 = await frame();
  const c0 = player.clock;
  let t = t0;
  for (let i = 0; i < 12; i++) t = await frame();
  return (player.clock - c0) / (t - t0);
}

const boxOf = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return `${r.left},${r.top},${r.width},${r.height},${getComputedStyle(el).opacity}`;
};

/** Resolves on a frame where `el` is drawn somewhere other than on the frame before. */
async function moving(el: HTMLElement): Promise<void> {
  await waitFor(
    async () => {
      const before = boxOf(el);
      await frame();
      expect(boxOf(el), 'the mock does not move').not.toBe(before);
    },
    { timeout: 10000, interval: 0 },
  );
}

export async function checkLoopControls(
  root: HTMLElement,
  player: LoopPlayer,
  el: HTMLElement,
): Promise<void> {
  const controls = within(root.querySelector<HTMLElement>('[data-loop-controls]')!);
  const speed = (s: string) => controls.getByRole('button', { name: `Speed ${s}x` });
  const pause = controls.getByRole('button', { name: 'Pause' });
  await waitFor(() => expect(pause).toBeEnabled());

  expect(speed('1')).toHaveAttribute('aria-pressed', 'true');
  const atOne = player.passMs / (await rate(player));

  await userEvent.click(speed('0.25'));
  expect(speed('0.25')).toHaveAttribute('aria-pressed', 'true');
  expect(speed('1')).toHaveAttribute('aria-pressed', 'false');
  const atQuarter = player.passMs / (await rate(player));
  const ratio = atQuarter / atOne;
  expect(
    ratio > 3.4 && ratio < 4.6,
    `a pass takes ${atOne.toFixed(0)}ms at 1x and ${atQuarter.toFixed(0)}ms at 0.25x`,
  ).toBe(true);

  await moving(el);
  await userEvent.click(pause);
  expect(pause).toHaveAttribute('aria-pressed', 'true');
  const held = boxOf(el);
  await frame();
  await frame();
  expect(boxOf(el), 'the mock moves while paused').toBe(held);

  await userEvent.click(pause);
  await userEvent.click(speed('1'));
  expect(pause).toHaveAttribute('aria-pressed', 'false');
  await moving(el);
}
