/**
 * A read-only line that says how the motion mocks play: the toolbar's Pause
 * and Speed set it (`motionPlayback.ts`), this only reflects it. Under
 * reduced motion nothing loops, and the line says so instead. Beside each
 * looping mock, the step its cycle is in.
 */

import { useSyncExternalStore } from 'react';
import { describePlayback, getPlayback, subscribePlayback } from './motionPlayback';
import { HOLD, type LoopPlayer } from './motionLoop';

const QUERY = '(prefers-reduced-motion: reduce)';

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = matchMedia(QUERY);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    () => matchMedia(QUERY).matches,
  );
}

const line = { margin: 0, font: '12px sans-serif', color: 'inherit' } as const;

export function PlaybackStatus() {
  const playback = useSyncExternalStore(subscribePlayback, getPlayback);
  const reduced = useReducedMotion();
  if (reduced) {
    return (
      <p style={line} data-loop-note>
        Reduced motion is on: the mocks show where each motion ends, and do not loop.
      </p>
    );
  }
  return (
    <p style={line} data-loop-status>
      {describePlayback(playback)}. Pause and speed are in Storybook’s toolbar.
    </p>
  );
}

/** The step a demo's cycle is in ("split", "hold", "close"), as plain text: no live region, it would chatter. */
export function StepLabel({ player }: { player: LoopPlayer }) {
  const step = useSyncExternalStore(player.subscribeStep, () => player.step);
  return (
    <p style={line} data-step-label>
      Step: {step || HOLD}
    </p>
  );
}
