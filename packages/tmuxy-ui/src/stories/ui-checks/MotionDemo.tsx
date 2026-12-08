/**
 * One demo of the motion catalogue: a cycle of motions played by anime.js
 * over plain mock pieces in a loop, paused and sped as the toolbar says
 * (`motionPlayback.ts`), with the step it is in named under it. No app
 * component: a stage of plain elements (`uiMock.css`), or the mock of
 * recorded states (`SceneDemo`).
 *
 * A stage lays out at its own size and is drawn as wide as the column it
 * sits in, by CSS `zoom`: zoom lays the text out again at the larger size,
 * so it stays as crisp as the page's own, where a `transform: scale()` up
 * would be a magnified bitmap while it moves.
 *
 * The steps the loop was built with are written on the figure as
 * `data-steps` ("split 180|close 180"), so a story can hold every demo to the
 * timings it claims to show.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LoopPlayer, cycleTimeline, type CycleStep, type PassSync } from './motionLoop';
import { StepLabel } from './PlaybackStatus';
import { UiMock } from './UiMock';
import { sceneFromFixture } from './mockScene';
import { relativeBox } from './drawnCompare';
import { useGridBox } from '../gridBox';
import type { Fixture } from '../fixtures/FixtureAdapter';
import type { Frame } from './motionCompare';
import type { MockSides } from './paneReferences';

/** Writes a demo's cycle over the pieces in `stage`. */
export type Cycle = (stage: HTMLElement) => CycleStep[];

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

/**
 * Whether the mock's mono font has loaded, regular and bold: until then a
 * piece measured (a tab's width, a cell) is the fallback font's. A theme
 * that changes the font remounts the demos, which load it again.
 */
function useMonoFont(): boolean {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    const family = getComputedStyle(document.documentElement).getPropertyValue('--font-mono');
    Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 15px ${family}`, 'M')))
      .catch(() => [])
      .then(() => document.fonts.ready)
      .then(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, []);
  return loaded;
}

export function MotionDemo({
  id,
  name,
  cycle,
  ready = true,
  className = 'uim uim-demo',
  size = STAGE,
  together,
  children,
}: {
  id: string;
  name: string;
  cycle: Cycle;
  /** Demos this one starts its passes with, side by side. */
  together?: PassSync;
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
  const [steps, setSteps] = useState<string | null>(null);
  const fontLoaded = useMonoFont();
  const drawn = ready && fontLoaded && fit.zoom !== null;
  useEffect(() => {
    const el = stage.current;
    if (!drawn || !el) return;
    const loop = cycleTimeline(cycle(el));
    player.attach(loop, el, name);
    const leave = together?.join(player);
    setSteps(
      loop.segments
        .filter((s) => !s.hold)
        .map((s) => `${s.label} ${s.end - s.start}`)
        .join('|'),
    );
    return () => {
      leave?.();
      player.detach();
    };
  }, [drawn, cycle, player, name, together]);
  return (
    // `sb-unstyled`: Storybook's docs typography (its sans font on every div
    // and span of a docs page) leaves the demo alone, so the mock draws in its own fonts.
    <figure
      ref={fit.ref}
      className="sb-unstyled"
      data-motion-demo={id}
      data-steps={steps ?? undefined}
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
      <figcaption>
        <StepLabel player={player} />
      </figcaption>
    </figure>
  );
}

/** The mock's panes in every recorded state a cycle passes through. */
export interface SceneStates {
  /** A pane as the mock draws it, by tmux id. */
  el: (id: string) => HTMLElement;
  /** The change from one state to another, as a pane reference reads it; `new` is the pane `from` has not. */
  sides: (from: string, to: string) => MockSides;
}

/** Where an element sits in its positioned parent, as the mock places it. */
const inParent = (el: HTMLElement): Frame => ({
  ...relativeBox(el, el.offsetParent ?? el),
  opacity: parseFloat(getComputedStyle(el).opacity),
});

const panesOf = (mock: Element) =>
  new Map(
    [...mock.querySelectorAll<HTMLElement>('.uim-pane[data-pane-id]')].map((p) => [
      p.dataset.paneId!,
      p,
    ]),
  );

const hidden = { position: 'absolute', inset: 0, visibility: 'hidden' } as const;

/** Reads the shown mock and every state's mock, laid out out of sight, by pane. */
function sceneStates(stage: HTMLElement, states: string[]): SceneStates {
  const shown = panesOf(stage.querySelector('[data-scene-shown] [data-ui-mock]')!);
  const boxes = new Map(
    states.map((state) => {
      const mock = stage.querySelector(`[data-scene-state="${state}"] [data-ui-mock]`)!;
      return [state, new Map([...panesOf(mock)].map(([id, el]) => [id, inParent(el)]))];
    }),
  );
  const el = (id: string) => {
    const found = shown.get(id);
    if (!found) throw new Error(`the mock draws no pane ${id}`);
    return found;
  };
  const box = (id: string, state: string) => boxes.get(state)?.get(id) ?? null;
  return {
    el,
    sides: (from, to) => {
      const known = boxes.get(from)!;
      const added = [...boxes.get(to)!.keys()].find((id) => !known.has(id));
      const pane = (id: string) => (id === 'new' && added ? added : id);
      return {
        el: (id) => el(pane(id)),
        before: (id) => box(pane(id), from),
        after: (id) => box(pane(id), to)!,
      };
    },
  };
}

/**
 * Pane motions over the mock of recorded states (`fixtures/gen`, the screens
 * tmux drew), zoomed to the figure's width like any stage: `show` drawn, and
 * every state the cycle passes through laid out out of sight, to measure
 * where each pane is in it.
 */
export function SceneDemo({
  id,
  name,
  fixture,
  show,
  states,
  cycle,
  together,
}: {
  id: string;
  name: string;
  fixture: Fixture;
  show: string;
  states: string[];
  cycle: (s: SceneStates) => CycleStep[];
  together?: PassSync;
}) {
  const frame = useGridBox(fixture.cols, fixture.rows);
  const scenes = useMemo(
    () => new Map([show, ...states].map((state) => [state, sceneFromFixture(fixture, state)])),
    [fixture, show, states],
  );
  const run = useCallback<Cycle>((stage) => cycle(sceneStates(stage, states)), [cycle, states]);
  const grid = { cols: fixture.cols, rows: fixture.rows };
  return (
    <MotionDemo
      id={id}
      name={name}
      cycle={run}
      ready={!!frame}
      className="uim-demo-scene"
      size={frame ?? STAGE}
      together={together}
    >
      {frame && (
        <div style={{ position: 'relative', width: frame.width }}>
          <div data-scene-shown>
            <UiMock scene={scenes.get(show)!} frame={frame} {...grid} />
          </div>
          {states.map((state) => (
            <div key={state} data-scene-state={state} style={hidden} aria-hidden="true">
              <UiMock scene={scenes.get(state)!} frame={frame} {...grid} />
            </div>
          ))}
        </div>
      )}
    </MotionDemo>
  );
}
