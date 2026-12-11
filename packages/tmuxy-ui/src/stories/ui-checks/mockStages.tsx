/**
 * What every piece demo of the motion catalogue plays on: the whole mock,
 * with the moving piece where the app draws it. On the desktop, the mock the
 * pane demos use (`UiMock`: the top bar, the panes, the status line) at the
 * same 80 by 24 cells; on the phone, the whole upright screen as the app
 * lays it out (`styles/phone.css`): the tab strip, the terminal and tmux's
 * status line at the phone's cell, the key row, and the sheet under them.
 * A piece over the window (a menu, a toast) is drawn over the whole mock; a
 * piece over the panes (a drawer, an overlay) over the pane area.
 */

import type { CSSProperties, ReactNode } from 'react';
import { asFixture } from '../fixtures/FixtureAdapter';
import moves from '../fixtures/gen/ui-check-moves.json';
import threeTabs from '../fixtures/gen/ui-check-three-tabs.json';
import floatFixture from '../fixtures/gen/ui-check-float.json';
import { useGridBox } from '../gridBox';
import { MotionDemo, STAGE, type Cycle } from './MotionDemo';
import type { PassSync } from './motionLoop';
import { relativeBox } from './drawnCompare';
import { part } from './demoParts';
import { sceneFromFixture } from './mockScene';
import { PhoneMock, PHONE_SCREEN } from './PhoneMock';
import { UiMock, type MockScene } from './UiMock';
import type { PointerShape } from './pointer';
import { Pointer } from './PointerGlyph';

const COLS = 80;
const ROWS = 24;

const lines = (...texts: string[]) => texts.map((text) => [{ text }]);

/**
 * The desktop scene: the recorded two panes side by side, the right one
 * active, each with a few lines of text, in a session of three tabs.
 */
const two = sceneFromFixture(asFixture(moves), 'two');
const tabs = sceneFromFixture(asFixture(threeTabs), 'charlie-active');
const [left, right] = two.panes;
export const DESK: MockScene = {
  ...two,
  tabs: tabs.tabs,
  panes: [
    { ...left, rows: lines('$ make', 'cc -O2 -c main.c', 'cc -o app main.o', '$ ') },
    {
      ...right,
      rows: lines(
        '$ git status',
        'On branch main',
        'nothing to commit, working tree clean',
        '$ cat notes.txt',
        'split the stage',
        '$ ',
      ),
      cursor: { x: 2, y: 5, char: ' ' },
    },
  ],
};

/** The recorded float over its one pane. */
export const FLOAT_SCENE = sceneFromFixture(asFixture(floatFixture), 'float');

/** The phone's scene: one pane, three tabs. */
export const PHONE: MockScene = {
  ...tabs,
  panes: tabs.panes.map((p) => ({
    ...p,
    rows: lines('$ git log --oneline', 'a1f3c9e motion demos', '7d8714b cycles', '$ '),
    cursor: { x: 2, y: 3, char: ' ' },
  })),
};

/** The whole desktop mock: `scene`, then `layers` laid over it (each hidden until a step shows it). */
export interface DeskStage {
  kind: 'desk';
  scene?: MockScene;
  layers?: MockScene[];
  /** Over the pane area. */
  body?: ReactNode;
  /** Over the whole mock. */
  over?: ReactNode;
  /** The pointer, when the mouse drives the motion. */
  pointer?: Exclude<PointerShape, 'touch'>;
}

/** The whole phone screen: `view` in its sheet, `over` over everything. */
export interface PhoneStage {
  kind: 'phone';
  view?: ReactNode;
  over?: ReactNode;
  /** A touch dot, when a finger drives the motion. */
  pointer?: 'touch';
}

export type Stage = DeskStage | PhoneStage;

/** A layer over the mock, above its active pane and cursor, hidden until a step shows it. */
const hiddenLayer: CSSProperties = { position: 'absolute', inset: 0, zIndex: 4, opacity: 0 };

function DeskDemo({ stage, ...demo }: DemoProps & { stage: DeskStage }) {
  const frame = useGridBox(COLS, ROWS);
  const grid = { cols: COLS, rows: ROWS };
  return (
    <MotionDemo {...demo} ready={!!frame} size={frame ?? STAGE} pointer={stage.pointer}>
      {frame && (
        <div style={{ position: 'relative', width: frame.width }}>
          <UiMock scene={stage.scene ?? DESK} frame={frame} plain body={stage.body} {...grid}>
            {stage.over}
            {stage.pointer && <Pointer shape={stage.pointer} />}
          </UiMock>
          {stage.layers?.map((scene, i) => (
            <div key={i} data-part={`layer-${i + 1}`} style={hiddenLayer}>
              <UiMock scene={scene} frame={frame} plain {...grid} />
            </div>
          ))}
        </div>
      )}
    </MotionDemo>
  );
}

/** A phone is drawn at most a little taller than its column is wide. */
const PHONE_ASPECT = 1.15;

function PhoneDemo({ stage, ...demo }: DemoProps & { stage: PhoneStage }) {
  return (
    <MotionDemo {...demo} size={PHONE_SCREEN} aspect={PHONE_ASPECT} pointer={stage.pointer}>
      <PhoneMock scene={PHONE} view={stage.view}>
        {stage.over}
        {stage.pointer && <Pointer shape="touch" />}
      </PhoneMock>
    </MotionDemo>
  );
}

interface DemoProps {
  id: string;
  name: string;
  cycle: Cycle;
  together?: PassSync;
}

/** A demo over the whole mock, desktop or phone, with its pieces. */
export const StageDemo = ({ stage, ...demo }: DemoProps & { stage: Stage }) =>
  stage.kind === 'phone' ? (
    <PhoneDemo stage={stage} {...demo} />
  ) : (
    <DeskDemo stage={stage} {...demo} />
  );

/** The element of the stage `selector` finds. */
export function find(stage: HTMLElement, selector: string): HTMLElement {
  const el = stage.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`the demo has no ${selector}`);
  return el;
}

/** A tab of the mock's top bar, by name. */
export const tab = (stage: HTMLElement, name: string) => find(stage, `[data-tab="${name}"]`);

/** A pane of the mock, by tmux id. */
export const pane = (stage: HTMLElement, id: string) => find(stage, `[data-pane-id="${id}"]`);

/** `el`'s box in `piece`'s positioned parent, in that parent's own px: where to put `piece` to sit on it. */
export const boxFor = (piece: HTMLElement, el: Element) =>
  relativeBox(el, piece.offsetParent ?? piece);

/** Writes a box (any of left, top, width, height) on `piece`, in px. */
export function put(
  piece: HTMLElement,
  box: Partial<Record<'left' | 'top' | 'width' | 'height', number>>,
) {
  for (const [key, v] of Object.entries(box)) piece.style.setProperty(key, `${v}px`);
}

/** The mock's cell, in px: one column's width and one row's height. */
export function cellOf(stage: HTMLElement): { cw: number; ch: number } {
  const s = getComputedStyle(find(stage, '.uim-grid'));
  return { cw: parseFloat(s.getPropertyValue('--cw')), ch: parseFloat(s.getPropertyValue('--ch')) };
}

/** The copy flash's wash (`.copy-flash`), washed out until a flash shows it. */
export const WASH_STAGE: DeskStage = {
  kind: 'desk',
  body: <div className="uim-piece uim-wash" data-part="wash" style={{ opacity: 0 }} />,
};

/** The wash over the two lines copied: the right pane's second and third, as far as their text goes. */
export function placeWash(s: HTMLElement) {
  const wash = part(s, 'wash');
  const [a, b] = [...pane(s, '%1').querySelectorAll('.uim-row')]
    .slice(1, 3)
    .map((row) => boxFor(wash, row.firstElementChild!));
  put(wash, {
    left: a.left,
    top: a.top,
    width: Math.max(a.width, b.width),
    height: b.top + b.height - a.top,
  });
}

/** The desktop scene with the focus on the left pane: its cursor there, on its prompt. */
export const DESK_LEFT: MockScene = {
  ...DESK,
  panes: DESK.panes.map((p, i) => ({
    ...p,
    active: i === 0,
    cursor: i === 0 ? { x: 2, y: 3, char: ' ' } : null,
  })),
};

/** The sidebar tree (styles/sidebar-tree.css): a row per tab, the current one's panes under it. */
export const Tree = () => (
  <div className="uim-tree">
    {DESK.tabs.map((t) => (
      <div key={t.name}>
        <div className="uim-tree-row uim-tree-tab">
          {t.active ? '▾' : '▸'} {t.name}
        </div>
        {t.active && (
          <div className="uim-tree-children" data-part="children">
            {DESK.panes.map((p, i) => (
              <div key={p.id} className="uim-tree-row">
                {i === DESK.panes.length - 1 ? '└' : '├'} {p.title}
              </div>
            ))}
          </div>
        )}
      </div>
    ))}
  </div>
);

/** Puts a surface anchored to `name` where `positionSurface` does: centred under it, 6px below. */
export function underTab(s: HTMLElement, card: HTMLElement, name: string) {
  const t = boxFor(card, tab(s, name));
  put(card, { left: t.left + t.width / 2 - card.offsetWidth / 2, top: t.top + t.height + 6 });
}

/** What a demo must draw to show the whole UI: the desktop's three parts, and the phone's five. */
const WHOLE = {
  desk: { 'top bar': '.uim-tabs', pane: '.uim-pane', 'status line': '.uim-status' },
  phone: {
    'tab strip': '.uim-phone-strip',
    pane: '.uim-pane',
    'status line': '.uim-status',
    'key row': '.uim-keys',
    sheet: '.uim-phone-lower',
  },
};

/**
 * Each demo figure on the page that does not draw the whole mock: every part
 * of it (its top bar, a pane, its status line, or the phone's) must be in
 * the demo's stage, one of each with a box that is not empty.
 */
export function wholeMockOff(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>('[data-motion-demo]')].flatMap((figure) => {
    const stage = figure.querySelector('[role=img]')!.getBoundingClientRect();
    const mock = figure.querySelector<HTMLElement>('[data-ui-mock]');
    const parts = WHOLE[mock?.classList.contains('uim-phone') ? 'phone' : 'desk'];
    // Any one of them: a stack's card tucked behind another has no height.
    return Object.entries(parts).flatMap(([name, selector]) => {
      const inside = [...(mock?.querySelectorAll(selector) ?? [])].some((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.left >= stage.left - 1 &&
          r.right <= stage.right + 1 &&
          r.top < stage.bottom &&
          r.bottom > stage.top
        );
      });
      return inside ? [] : [`${figure.dataset.motionDemo}: no ${name} in the demo`];
    });
  });
}
