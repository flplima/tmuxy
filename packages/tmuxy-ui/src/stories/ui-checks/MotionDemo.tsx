/**
 * One motion of the catalogue, played by anime.js over plain mock pieces in
 * a loop, paused and sped as the toolbar says (`motionPlayback.ts`). No app component: a stage of plain
 * elements (`uiMock.css`), or the mock of a recorded state (`SceneDemo`).
 *
 * A stage lays out at its own size and is drawn as wide as the column it
 * sits in, by CSS `zoom`: zoom lays the text out again at the larger size,
 * so it stays as crisp as the page's own, where a `transform: scale()` up
 * would be a magnified bitmap while it moves.
 *
 * How long the motion lasts is written on the figure as `data-duration`, so
 * a story can hold every demo to the timing it claims to show.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Timeline } from 'animejs';
import type { Build } from './demoParts';
import { LoopPlayer, loopTimeline } from './motionLoop';
import { UiMock } from './UiMock';
import { sceneFromFixture } from './mockScene';
import { relativeBox } from './drawnCompare';
import { useGridBox } from '../gridBox';
import type { Fixture } from '../fixtures/FixtureAdapter';
import type { Frame } from './motionCompare';

const figure = { margin: '8px 0 24px' } as const;

/** A stage of plain pieces, in its own px: 360 by 150 inside its 1px border, where `at` places them. */
const STAGE = { width: 362, height: 152 } as const;

/** How far to zoom a stage `width` wide to fill the figure, followed as the figure resizes. */
function useFitZoom(width: number) {
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // A hair under the room, so rounding never makes the page scroll sideways.
  return { ref, zoom: room ? Math.max(room - 1, 0) / width : null };
}

export function MotionDemo({
  id,
  name,
  build,
  ready = true,
  className = 'uim uim-demo',
  size = STAGE,
  children,
}: {
  id: string;
  name: string;
  build: Build;
  /** False while the stage is still measuring what the motion needs. */
  ready?: boolean;
  className?: string;
  /** The stage's own size, in px, before it is zoomed to the figure's width. */
  size?: { width: number; height: number };
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const fit = useFitZoom(size.width);
  const [player] = useState(() => new LoopPlayer());
  const [duration, setDuration] = useState<number | null>(null);
  const drawn = ready && fit.zoom !== null;
  useEffect(() => {
    const el = stage.current;
    if (!drawn || !el) return;
    const loop = loopTimeline((tl) => build(el, tl));
    player.attach(loop);
    setDuration(loop.motionMs);
    return () => player.detach();
  }, [drawn, build, player]);
  return (
    <figure
      ref={fit.ref}
      data-motion-demo={id}
      data-duration={duration ?? undefined}
      style={figure}
    >
      <div
        ref={stage}
        className={className}
        style={{ ...size, zoom: fit.zoom ?? 1, boxSizing: 'border-box' }}
        aria-label={`${name} demo`}
        role="img"
      >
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

const hidden = { position: 'absolute', inset: 0, visibility: 'hidden' } as const;

/**
 * A pane motion over the mock of two recorded states (`fixtures/gen`, the
 * screens tmux drew), zoomed to the figure's width like any stage: the end
 * state shown, the start state laid out out of sight to measure where each
 * pane comes from.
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
      size={frame ?? STAGE}
    >
      {frame && (
        <div style={{ position: 'relative', width: frame.width }}>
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
