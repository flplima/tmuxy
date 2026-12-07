/**
 * Pause and speed for a looping reference motion (`LoopPlayer`): plain
 * buttons, each with a name and a pressed state, reached by Tab. Under
 * reduced motion nothing loops, and the controls say so instead.
 */

import { useSyncExternalStore } from 'react';
import { SPEEDS, type LoopPlayer } from './motionLoop';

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

const bar = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  font: '12px sans-serif',
  color: 'inherit',
} as const;

const button = {
  font: '12px sans-serif',
  padding: '2px 8px',
  borderRadius: 4,
  border: '1px solid #777',
  background: '#333',
  color: '#eee',
  cursor: 'pointer',
} as const;

const pressedButton = {
  ...button,
  background: '#ddd',
  color: '#111',
  borderColor: '#ddd',
} as const;

export function LoopControls({ player, label }: { player: LoopPlayer; label: string }) {
  const state = useSyncExternalStore(player.subscribe, player.getState);
  const reduced = useReducedMotion();
  if (reduced) {
    return (
      <p style={{ ...bar, margin: 0 }} data-loop-note>
        Reduced motion is on: the mock shows where the motion ends, and does not loop.
      </p>
    );
  }
  return (
    <div role="group" aria-label={label} style={bar} data-loop-controls>
      <button
        type="button"
        style={state.paused ? pressedButton : button}
        aria-pressed={state.paused}
        disabled={!state.ready}
        onClick={() => player.setPaused(!state.paused)}
      >
        Pause
      </button>
      <span aria-hidden="true" style={{ margin: '0 4px' }}>
        Speed
      </span>
      {SPEEDS.map((speed) => (
        <button
          key={speed}
          type="button"
          style={state.speed === speed ? pressedButton : button}
          aria-pressed={state.speed === speed}
          aria-label={`Speed ${speed}x`}
          onClick={() => player.setSpeed(speed)}
        >
          {speed}x
        </button>
      ))}
    </div>
  );
}
