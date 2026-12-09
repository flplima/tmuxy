/**
 * One demo of the motion catalogue: a cycle of motions played by anime.js
 * over the whole plain mock in a loop, paused and sped as the toolbar says
 * (`motionPlayback.ts`), with the step it is in named under it. No app
 * component: the mock and its pieces (`mockStages.tsx`), or the mock of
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

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { LoopPlayer, cycleTimeline, type CycleStep, type PassSync } from './motionLoop';
import { StepLabel } from './PlaybackStatus';
import { UiMock } from './UiMock';
import { MockLookContext, type MockLook } from './mockLook';
import { handOf, type PointerShape } from './pointer';
import { Pointer } from './PointerGlyph';
import { sceneFromFixture } from './mockScene';
import { relativeBox } from './drawnCompare';
import { useGridBox } from '../gridBox';
import './demoMock.css';
import type { Fixture } from '../fixtures/FixtureAdapter';
import type { Frame } from './motionCompare';
import type { MockSides } from './paneReferences';

/** Writes a demo's cycle over the pieces in `stage`. */
export type Cycle = (stage: HTMLElement) => CycleStep[];

const figure = { margin: '8px 0 24px' } as const;

/** How far outside the viewport a demo still plays, so one scrolled to is already moving. */
const NEAR = '200px 0px';

/** The size a stage holds while the grid it draws is still being measured. */
export const STAGE = { width: 362, height: 152 } as const;

/**
 * How far to zoom a stage to fill the figure's width, followed as the figure
 * resizes; a stage taller than `aspect` times that width (a phone) is drawn
 * that tall instead, and centred.
 */
function useFitZoom({ width, height }: { width: number; height: number }, aspect = Infinity) {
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
  const fill = room ? Math.max(room - 1, 0) : null;
  return { ref, zoom: fill && Math.min(fill / width, (fill * aspect) / height) };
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

/**
 * One device pixel inside a stage drawn at `zoom`: what a hairline of the
 * proposed look is (`proposedLook.css`), so zooming a mock does not thicken it.
 */
const hairline = (zoom: number | null) =>
  ({
    boxSizing: 'border-box',
    '--uim-hair': `${1 / ((zoom ?? 1) * (window.devicePixelRatio || 1))}px`,
  }) as CSSProperties;

export function MotionDemo({
  id,
  name,
  cycle,
  ready = true,
  size,
  aspect,
  together,
  look = 'proposed',
  pointer,
  children,
}: {
  id: string;
  name: string;
  cycle: Cycle;
  /** The look its mock draws: the proposed one, but for a pair's "App today" side. */
  look?: MockLook;
  /** The pointer it draws, when a mouse or a finger drives its motion. */
  pointer?: PointerShape;
  /** Demos this one starts its passes with, side by side. */
  together?: PassSync;
  /** False while the stage is still measuring what the motion needs. */
  ready?: boolean;
  /** The stage's own size, in px, before it is zoomed to the figure's width. */
  size: { width: number; height: number };
  /** The tallest the stage is drawn, as a share of the figure's width. */
  aspect?: number;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const fit = useFitZoom(size, aspect);
  const [player] = useState(() => new LoopPlayer());
  const [steps, setSteps] = useState<string | null>(null);
  const fontLoaded = useMonoFont();
  const drawn = ready && fontLoaded && fit.zoom !== null;
  useEffect(() => {
    const el = fit.ref.current;
    if (!el) return;
    // Only a demo near the viewport plays: a page of dozens stays light. One
    // delivery can hold several entries for the demo (it came near, then the
    // page grew under it): the last one is where it is now.
    const observer = new IntersectionObserver(
      (entries) => player.setNear(entries[entries.length - 1].isIntersecting),
      {
        rootMargin: NEAR,
      },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit.ref, player]);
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
      data-hand={handOf(pointer)}
      data-look={look}
      style={figure}
    >
      <div
        ref={stage}
        className="uim-demo-scene"
        style={{ ...size, zoom: fit.zoom ?? 1, ...hairline(fit.zoom), margin: '0 auto' }}
        aria-label={`${name} demo`}
        role="img"
      >
        <MockLookContext.Provider value={look}>{children}</MockLookContext.Provider>
      </div>
      <figcaption>
        <StepLabel player={player} />
      </figcaption>
    </figure>
  );
}

/** The mock's panes in every recorded state a cycle passes through. */
export interface SceneStates {
  /** The stage the scene is drawn on: where a demo's pointer is. */
  stage: HTMLElement;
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
    stage,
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
  look,
  pointer,
}: {
  id: string;
  name: string;
  fixture: Fixture;
  show: string;
  states: string[];
  cycle: (s: SceneStates) => CycleStep[];
  together?: PassSync;
  look?: MockLook;
  pointer?: PointerShape;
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
      size={frame ?? STAGE}
      together={together}
      look={look}
      pointer={pointer}
    >
      {frame && (
        <div style={{ position: 'relative', width: frame.width }}>
          <div data-scene-shown>
            <UiMock scene={scenes.get(show)!} frame={frame} plain {...grid}>
              {pointer && <Pointer shape={pointer} />}
            </UiMock>
          </div>
          {states.map((state) => (
            <div key={state} data-scene-state={state} style={hidden} aria-hidden="true">
              <UiMock scene={scenes.get(state)!} frame={frame} plain {...grid} />
            </div>
          ))}
        </div>
      )}
    </MotionDemo>
  );
}
