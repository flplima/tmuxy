/**
 * One motion of the catalogue, played by anime.js over plain mock pieces in
 * a loop, with its own pause and speed. No app component: a stage of plain
 * elements (`uiMock.css`), or the mock of a recorded state (`SceneDemo`).
 *
 * The timeline a demo builds is written on the figure as `data-duration`, so
 * a story can hold every demo to the timing it claims to show.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Timeline } from 'animejs';
import type { Build } from './demoParts';
import { LoopControls } from './LoopControls';
import { LoopPlayer, loopTimeline } from './motionLoop';
import { UiMock } from './UiMock';
import { sceneFromFixture } from './mockScene';
import { relativeBox } from './drawnCompare';
import { useGridBox } from '../gridBox';
import type { Fixture } from '../fixtures/FixtureAdapter';
import type { Frame } from './motionCompare';

const figure = { margin: '8px 0 24px', display: 'grid', gap: 8, justifyItems: 'start' } as const;

export function MotionDemo({
  id,
  name,
  build,
  ready = true,
  className = 'uim uim-demo',
  style,
  children,
}: {
  id: string;
  name: string;
  build: Build;
  /** False while the stage is still measuring what the motion needs. */
  ready?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [player] = useState(() => new LoopPlayer());
  const [duration, setDuration] = useState<number | null>(null);
  useEffect(() => {
    if (!ready || !stage.current) return;
    const tl = loopTimeline();
    build(stage.current, tl);
    player.attach(tl);
    setDuration(tl.iterationDuration);
    return () => player.detach();
  }, [ready, build, player]);
  return (
    <figure data-motion-demo={id} data-duration={duration ?? undefined} style={figure}>
      <LoopControls player={player} label={`${name} playback`} />
      <div ref={stage} className={className} style={style} aria-label={`${name} demo`} role="img">
        {children}
      </div>
    </figure>
  );
}

/** The mock's pane boxes before and after a recorded change, for a pane motion. */
export interface SceneSides {
  el: (id: string) => HTMLElement;
  before: (id: string) => Frame | null;
  after: (id: string) => Frame;
}

/** Where an element sits in its positioned parent, as the mock places it. */
const inParent = (el: HTMLElement): Frame => ({
  ...relativeBox(el, el.offsetParent ?? el),
  opacity: parseFloat(getComputedStyle(el).opacity),
});

/** The panes of a mock, by tmux id; `new` is the one the other mock has not. */
function paneIn(mock: Element, id: string, other: Element): HTMLElement | null {
  const panes = [...mock.querySelectorAll<HTMLElement>('.uim-pane[data-pane-id]')];
  if (id !== 'new') return panes.find((p) => p.dataset.paneId === id) ?? null;
  const known = new Set(
    [...other.querySelectorAll<HTMLElement>('.uim-pane')].map((p) => p.dataset.paneId),
  );
  return panes.find((p) => !known.has(p.dataset.paneId)) ?? null;
}

const SCALE = 0.5;
const hidden = { position: 'absolute', inset: 0, visibility: 'hidden' } as const;

/**
 * A pane motion over the mock of two recorded states (`fixtures/gen`, the
 * screens tmux drew), drawn at half size: the end state shown, the start
 * state laid out out of sight to measure where each pane comes from.
 */
export function SceneDemo({
  id,
  name,
  fixture,
  from,
  to,
  build,
}: {
  id: string;
  name: string;
  fixture: Fixture;
  from: string;
  to: string;
  build: (m: SceneSides, tl: Timeline) => void;
}) {
  const frame = useGridBox(fixture.cols, fixture.rows);
  const scenes = useMemo(
    () => ({ after: sceneFromFixture(fixture, to), before: sceneFromFixture(fixture, from) }),
    [fixture, from, to],
  );
  const run = useCallback<Build>(
    (stage, tl) => {
      const after = stage.querySelector('[data-scene-after] [data-ui-mock]')!;
      const before = stage.querySelector('[data-scene-before] [data-ui-mock]')!;
      const el = (pane: string) => {
        const found = paneIn(after, pane, before);
        if (!found) throw new Error(`the mock draws no pane ${pane}`);
        return found;
      };
      const ends = new Map<string, Frame>();
      const sides: SceneSides = {
        el,
        before: (pane) => {
          const found = paneIn(before, pane, after);
          return found ? inParent(found) : null;
        },
        after: (pane) => {
          if (!ends.has(pane)) ends.set(pane, inParent(el(pane)));
          return ends.get(pane)!;
        },
      };
      build(sides, tl);
    },
    [build],
  );
  const grid = { cols: fixture.cols, rows: fixture.rows };
  return (
    <MotionDemo
      id={id}
      name={name}
      build={run}
      ready={!!frame}
      className="uim-demo-scene"
      style={frame ? { width: frame.width * SCALE, height: frame.height * SCALE } : undefined}
    >
      {frame && (
        <div
          style={{
            position: 'relative',
            width: frame.width,
            transform: `scale(${SCALE})`,
            transformOrigin: '0 0',
          }}
        >
          <div data-scene-after>
            <UiMock scene={scenes.after} frame={frame} {...grid} />
          </div>
          <div data-scene-before style={hidden} aria-hidden="true">
            <UiMock scene={scenes.before} frame={frame} {...grid} />
          </div>
        </div>
      )}
    </MotionDemo>
  );
}
