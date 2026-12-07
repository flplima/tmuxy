/**
 * How every looping motion mock in the preview plays: paused or not, and at
 * which speed. One setting for the whole page, set from Storybook's toolbar
 * (`.storybook/manager.ts` writes the `motionPaused` and `motionSpeed`
 * globals; `.storybook/preview.ts` hands every change of them to
 * `playbackFromGlobals`). Each `LoopPlayer` follows it, so all the demos of
 * the `Every motion` page, and the mock of a `UI checks/Motion` story, pause,
 * resume and change speed together.
 */

/** The speeds a person can pick, 1x the default. */
export const SPEEDS = [0.25, 0.5, 1] as const;
export type Speed = (typeof SPEEDS)[number];

export interface Playback {
  paused: boolean;
  speed: Speed;
}

/** The globals the toolbar writes, and what they are when nothing has set them. */
export const PLAYBACK_GLOBALS = { motionPaused: false, motionSpeed: '1' } as const;

let current: Playback = { paused: false, speed: 1 };
const listeners = new Set<() => void>();

export const getPlayback = (): Playback => current;

export const subscribePlayback = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const asSpeed = (v: unknown): Speed => SPEEDS.find((s) => String(s) === String(v)) ?? 1;

/** Takes the page's playback from Storybook's globals; anything else in them is ignored. */
export function playbackFromGlobals(globals: Record<string, unknown>): void {
  const next: Playback = {
    paused: globals.motionPaused === true,
    speed: asSpeed(globals.motionSpeed),
  };
  if (next.paused === current.paused && next.speed === current.speed) return;
  current = next;
  listeners.forEach((l) => l());
}

/** The playback as words, for the read-only line that reflects the toolbar. */
export const describePlayback = ({ paused, speed }: Playback): string =>
  `${paused ? 'Paused' : 'Playing'} at ${speed}x`;
