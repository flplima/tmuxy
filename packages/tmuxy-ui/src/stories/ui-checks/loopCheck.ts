/**
 * What a looping mock's cycle must be (`checkCycle`: it ends as it began,
 * its holds and steps where their constants put them), and what the
 * toolbar's Pause and Speed must do to the looping mocks of a page,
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
import { playEveryLoop, type LoopPlayer, type Segment } from './motionLoop';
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

/**
 * Resolves once every one of `els` has been drawn differently from how it was
 * drawn when the wait began: each is playing. Against the first reading, not
 * the frame before, so a demo whose motion is a short stretch of its pass (a
 * change made at once, after the pointer's travel) is seen however far apart
 * the readings fall on a slow machine; a mock already seen moving is not read
 * again.
 */
async function allMoving(els: HTMLElement[]): Promise<void> {
  const first = els.map(drawn);
  const seen = new Set<HTMLElement>();
  await waitFor(
    async () => {
      await frame();
      els.forEach((el, i) => !seen.has(el) && drawn(el) !== first[i] && seen.add(el));
      const still = els.length - seen.size;
      expect(still, `${still} of ${els.length} mocks never moved`).toBe(0);
    },
    { timeout: 10000, interval: 0 },
  );
}

/** One element as a loop draws it: its box, its own opacity and its own text. */
interface Piece {
  name: string;
  box: number[];
  opacity: number;
  text: string;
}

const nameOf = (el: HTMLElement, i: number) =>
  el.dataset.part ?? el.dataset.paneId ?? `${el.className || el.tagName.toLowerCase()} #${i}`;

/** What `root` and everything in it draws, in its own layout px (a zoom or a scale divided out). */
function pieces(root: HTMLElement): Piece[] {
  const scale = root.getBoundingClientRect().width / (root.offsetWidth || 1);
  return [root, ...root.querySelectorAll<HTMLElement>('*')].map((el, i) => {
    const r = el.getBoundingClientRect();
    return {
      name: nameOf(el, i),
      box: [r.left, r.top, r.width, r.height].map((v) => v / scale),
      opacity: parseFloat(getComputedStyle(el).opacity),
      text: [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join(''),
    };
  });
}

const BOX_KEYS = ['left', 'top', 'width', 'height'];
const fixed = (v: number) => v.toFixed(1);

/** Where two readings part, beyond 1px of a box or 0.02 of opacity: the first difference, or null. */
function parted(start: Piece[], end: Piece[]): string | null {
  if (start.length !== end.length)
    return `${start.length} elements at the start, ${end.length} at the end`;
  for (const [i, a] of start.entries()) {
    const b = end[i];
    const k = a.box.findIndex((v, j) => Math.abs(v - b.box[j]) > 1);
    if (k >= 0)
      return `${a.name} ${BOX_KEYS[k]}: ${fixed(a.box[k])}px at the start, ${fixed(b.box[k])}px at the end`;
    if (Math.abs(a.opacity - b.opacity) > 0.02)
      return `${a.name} opacity: ${a.opacity} at the start, ${b.opacity} at the end`;
    if (a.text !== b.text)
      return `${a.name} text: "${a.text}" at the start, "${b.text}" at the end`;
  }
  return null;
}

/** What a stretch of the pass gets wrong, read by seeking: a hold that moves, a step that does not. */
function stretchProblems(
  player: LoopPlayer,
  root: HTMLElement,
  look: (ms: number) => string,
  s: Segment,
): string[] {
  const ms = s.end - s.start;
  const at = (f: number) => look(s.start + ms * f);
  if (s.hold) {
    // Still from the moment the step before it ends to just before the next begins.
    const first = at(0);
    return [0.5, (ms - 1) / ms].some((f) => at(f) !== first)
      ? [`the ${s.label} at ${s.start} to ${s.end}ms moves`]
      : [];
  }
  if (ms === 0) {
    const pass = player.passMs;
    const after = s.end === pass ? (player.atPassEnd(), drawn(root)) : look(s.end + 1);
    return look(s.start - 1) === after ? [`"${s.label}" at ${s.start}ms changes nothing`] : [];
  }
  const inside = [0.25, 0.5, 0.75].map(at);
  return [
    ...(inside.every((d) => d === at(0))
      ? [`"${s.label}" has not moved inside ${s.start} to ${s.end}ms`]
      : []),
    ...(inside.every((d) => d === at(1)) ? [`"${s.label}" has landed before ${s.end}ms`] : []),
  ];
}

/**
 * One pass of a loop's cycle, read off its own clock by seeking it (no wait
 * in wall time): (a) it ends as it began, every box within 1px and every
 * opacity within 0.02, so the next pass goes on without a snap; (b) every
 * hold is still and every step moves, each from the start to the end its
 * constant says; (c) it lasts its holds and steps, and the next pass begins
 * there. `ends`, when given, are the first motion's start and end as its
 * reference timeline draws them: the pass starts on the one and its first
 * step lands on the other. A loop with no way back (`cycle` false: the
 * close story's mock has no pane to split back out) is held to all but (a).
 * Returns what is wrong, each line naming the loop.
 */
export function checkCycle(
  player: LoopPlayer,
  ends?: { look: () => string; from: string; to: string },
  cycle = true,
): string[] {
  const root = player.owner!;
  const pass = player.passMs;
  const look = (ms: number) => (player.at(ms), drawn(root));
  const sum = player.segments.reduce((n, s) => n + s.end - s.start, 0);
  const problems = [
    ...(sum === pass ? [] : [`the pass lasts ${pass}ms, its holds and steps ${sum}ms`]),
    ...(player.at(pass - 1) === 0 && player.at(pass + 1) === 1
      ? []
      : [`the next pass does not begin at ${pass}ms`]),
    ...player.segments.flatMap((s) => stretchProblems(player, root, look, s)),
  ];
  player.at(0);
  const start = pieces(root);
  if (ends && ends.look() !== ends.from)
    problems.push('the pass does not start where the motion starts');
  player.atPassEnd();
  const off = cycle && parted(start, pieces(root));
  if (off) problems.push(`the pass does not end where it starts: ${off}`);
  if (ends) {
    player.at(player.segments.find((s) => !s.hold)!.end);
    if (ends.look() !== ends.to)
      problems.push('the first step does not land where the motion ends');
  }
  player.at(0);
  player.resume();
  return problems.map((p) => `${player.name}: ${p}`);
}

/** Every loop put just before its motion, then watched until each has moved. */
async function allPlaying(players: LoopPlayer[], els: HTMLElement[]): Promise<void> {
  players.forEach((p) => p.skipToMotion());
  await allMoving(els);
}

/** The loops whose demo is well off the viewport: each holds still there. */
async function farLoopsHold(players: LoopPlayer[]): Promise<void> {
  const margin = 400;
  const far = players.filter((p) => {
    const r = p.owner!.getBoundingClientRect();
    // A demo plays with its partner (`PassSync`) while that one is near.
    return (r.top > innerHeight + margin || r.bottom < -margin) && !p.sync?.near;
  });
  await waitFor(async () => {
    const before = far.map((p) => p.clock);
    await frame();
    await frame();
    const moving = far.filter((p, i) => p.clock !== before[i]).map((p) => p.name);
    expect(moving, `loops far off the viewport still play: ${moving.join(', ')}`).toEqual([]);
  });
}

/**
 * Holds the page's loops to its playback: far off the viewport they hold
 * still; played everywhere, each runs 4 times slower at 0.25x than at 1x,
 * and every one stops while paused.
 */
export async function checkPlayback(players: LoopPlayer[], els: HTMLElement[]): Promise<void> {
  expect(getPlayback(), 'the page starts playing at 1x').toEqual({
    paused: PLAYBACK_GLOBALS.motionPaused,
    speed: Number(PLAYBACK_GLOBALS.motionSpeed),
  });
  await farLoopsHold(players);
  playEveryLoop(true);
  try {
    await playedEverywhere(players, els);
  } finally {
    playEveryLoop(false);
  }
}

async function playedEverywhere(players: LoopPlayer[], els: HTMLElement[]): Promise<void> {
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
