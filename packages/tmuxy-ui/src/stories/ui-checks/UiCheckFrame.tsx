/**
 * The mock and the app of the same recorded state side by side, the mock on
 * the left, each in a frame of the same size, so a person compares them by
 * eye and a play function by what they draw (`drawnCompare.ts`).
 *
 * The two frames are scaled as a whole, by one factor, to fill the width the
 * canvas has, and again when it changes. The scale is a `transform`, which
 * leaves layout alone: both sides lay out at their own size in CSS px, the
 * app measures the size tmux drew, and a comparison divides what it reads off
 * the screen by the scale (`relativeBox`), so 1px is still 1px of layout.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FixtureApp, type FixtureAppProps } from '../FixtureHarness';
import { useGridBox } from '../gridBox';
import { UiMock, type MockScene } from './UiMock';
import { PlaybackStatus, StepLabel } from './PlaybackStatus';
import type { LoopPlayer } from './motionLoop';
import { MockLookContext } from './mockLook';

const GAP = 16;
const PAD = 12;

const label = { margin: 0, font: '600 13px sans-serif', color: '#ccc' } as const;

const header = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  minHeight: 26,
  marginBottom: 6,
} as const;

/** Out of sight, the state a motion starts from: the mock's from-boxes are measured on it. */
const hidden = { position: 'absolute', inset: 0, visibility: 'hidden' } as const;

/** The width the story has to fill, followed as the canvas resizes. */
function useAvailableWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** One side: its name, and its frame drawn at `scale` in a box of the scaled size. */
function Side({
  name,
  frame,
  scale,
  controls,
  children,
}: {
  name: string;
  frame: { width: number; height: number };
  scale: number;
  controls?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} style={{ width: frame.width * scale }}>
      <div style={header}>
        <h2 style={label}>{name}</h2>
        {controls}
      </div>
      <div style={{ width: frame.width * scale, height: frame.height * scale }}>
        <div style={{ width: frame.width, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          {children}
        </div>
      </div>
    </section>
  );
}

export function UiCheckFrame({
  scene,
  before,
  loop,
  ...app
}: FixtureAppProps & {
  scene: MockScene;
  before?: MockScene;
  /** A motion story's loop: the mock replays the reference once the check is over. */
  loop?: LoopPlayer;
}) {
  const frame = useGridBox(app.fixture.cols, app.fixture.rows);
  useEffect(() => () => loop?.detach(), [loop]);
  const { ref, width } = useAvailableWidth();
  const grid = { cols: app.fixture.cols, rows: app.fixture.rows };
  const scale = frame && width ? (width - GAP) / (2 * frame.width) : null;
  return (
    <div
      ref={ref}
      style={{
        background: '#222',
        color: '#ccc',
        padding: PAD,
        minHeight: '100vh',
        boxSizing: 'border-box',
      }}
    >
      {frame && scale && (
        <div style={{ display: 'flex', gap: GAP, alignItems: 'flex-start' }}>
          <Side
            name="Mock"
            frame={frame}
            scale={scale}
            controls={
              loop && (
                <>
                  <PlaybackStatus />
                  <StepLabel player={loop} />
                </>
              )
            }
          >
            {/* A motion story's mock loops for the eye, ahead of the app: the
                proposed look. Its check compares boxes and opacity only, which
                the look leaves alone; the static checks draw the app's look. */}
            <MockLookContext.Provider value={loop ? 'proposed' : 'app'}>
              <div data-ui-mock-frame style={{ position: 'relative' }}>
                <UiMock scene={scene} frame={frame} {...grid} />
                {before && (
                  <div data-ui-mock-before style={hidden} aria-hidden="true">
                    <UiMock scene={before} frame={frame} {...grid} />
                  </div>
                )}
              </div>
            </MockLookContext.Provider>
          </Side>
          <Side name="App" frame={frame} scale={scale}>
            <div data-ui-app>
              <FixtureApp {...app} />
            </div>
          </Side>
        </div>
      )}
    </div>
  );
}
