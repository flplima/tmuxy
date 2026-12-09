/**
 * The drags the layout follows, in the motion list (`motionList.tsx`): a
 * pane divider, and the edge of the open left sidebar. Nothing of the app's
 * eases either: the pointer moves, and the boxes take each whole cell it
 * reaches, at once (a change of the window's size, or a drag, turns the
 * layout's transitions off: `suppressLayoutTransition` in
 * machines/app/actions/layout/modelUpdate.ts, `.pane-layout-resizing`). Each
 * demo drags out and back, so a pass ends where it began.
 */

import type { Timeline } from 'animejs';
import { part } from './demoParts';
import { boxFor, cellOf, DESK, find, pane, put, Tree } from './mockStages';
import { DRAG_FOLLOW } from './motionReference';
import { single, type DemoEntry, type Step } from './motionEntry';
import { relativeBox } from './drawnCompare';
import { press, putPointer, spot, type Pt } from './pointer';
import type { MockScene } from './UiMock';

/** How many cells each drag goes out, and back. */
const CELLS = 6;

/** The pointer's travel on a drag: even, as the boxes step under it. */
const dragGlide = (tl: Timeline, s: HTMLElement, a: Pt, b: Pt, at: number) =>
  tl.add(
    part(s, 'pointer'),
    {
      left: { from: `${a.x}px`, to: `${b.x}px` },
      top: { from: `${a.y}px`, to: `${b.y}px` },
      duration: DRAG_FOLLOW.duration,
      ease: DRAG_FOLLOW.ease,
    },
    at,
  );

/** A pane's box in its grid, in px, as the mock draws it. */
const inGrid = (el: HTMLElement) => relativeBox(el, el.offsetParent ?? el);

/** What an element is set to, a number of cells out. */
type Cells = (k: number) => [HTMLElement, Record<string, string>][];

/**
 * Each cell of a drag, out (`out`) or back: `onCell(k)` puts the boxes where
 * they are `k` cells out, at the moment the pointer reaches that cell.
 */
function cellSteps(tl: Timeline, at: number, out: boolean, onCell: Cells) {
  for (let i = 1; i <= CELLS; i++) {
    const k = out ? i : CELLS - i;
    const when = at + ((i - 0.5) / CELLS) * DRAG_FOLLOW.duration;
    for (const [el, props] of onCell(k)) tl.set(el, props, when);
  }
}

const px = (v: number) => `${v}px`;

/** A drag out and its drag back, the button held from the first step to the end of the last. */
function dragSteps(
  [out, home]: [string, string],
  motion: string,
  ends: (s: HTMLElement) => [Pt, Pt],
  onCell: (s: HTMLElement) => Cells,
): Step<HTMLElement>[] {
  return [0, 1].map((i) => ({
    label: i === 0 ? out : home,
    timing: DRAG_FOLLOW,
    ...(i === 0 ? { motion } : { note: 'the same drag, the other way' }),
    hand: (s, tl, t) => {
      const [a, b] = ends(s);
      if (i === 0) press(tl, s, true, t);
      dragGlide(tl, s, i === 0 ? a : b, i === 0 ? b : a, t);
      if (i === 1) press(tl, s, false, t + DRAG_FOLLOW.duration);
    },
    play: (s, tl, t) => cellSteps(tl, t, i === 0, onCell(s)),
  }));
}

/* A pane divider: the left pane grows, the right one gives the room. */

/** The divider's middle, between the two panes' edges, and where the drag lets go of it. */
const dividerEnds = (s: HTMLElement): [Pt, Pt] => {
  const [a, b] = [spot(s, pane(s, '%0'), 1, 0.55), spot(s, pane(s, '%1'), 0, 0.55)];
  const at = { x: (a.x + b.x) / 2, y: a.y };
  return [at, { ...at, x: at.x + CELLS * cellOf(s).cw }];
};

const dividerCells =
  (s: HTMLElement): Cells =>
  (k) => {
    const { cw } = cellOf(s);
    const [left, right] = [pane(s, '%0'), pane(s, '%1')];
    const [l, r] = [inGrid(left), inGrid(right)];
    return [
      [left, { width: px(l.width + k * cw) }],
      [right, { left: px(r.left + k * cw), width: px(r.width - k * cw) }],
    ];
  };

/* The left sidebar, docked and open: its tree beside the panes, its edge dragged. */

/** The tree column's width, in cells (`SIDEBAR_DOCK.leftCols`). */
const DOCK_COLS = 30;

/** The desktop scene with the left sidebar open: the panes in the cells right of its column. */
const BESIDE_DOCK: MockScene = {
  ...DESK,
  tree: null,
  panes: DESK.panes.map((p, i) => ({
    ...p,
    x: i === 0 ? DOCK_COLS + 1 : DOCK_COLS + 26,
    width: 24,
  })),
};

/** Where the edge is grabbed (the middle of the column's right edge), and where it is let go. */
const edgeEnds = (s: HTMLElement): [Pt, Pt] => {
  const at = spot(s, part(s, 'dock'), 1, 0.5);
  return [at, { ...at, x: at.x + CELLS * cellOf(s).cw }];
};

/** The top bar's left cluster, docked to the column: as wide, its half of the divider on its right. */
const cluster = (s: HTMLElement) => find(s, '.uim-cluster');

const edgeCells = (s: HTMLElement): Cells => {
  const { cw } = cellOf(s);
  const [dock, bar] = [part(s, 'dock'), cluster(s)];
  const [left, right] = [pane(s, '%0'), pane(s, '%1')];
  const [d, c, l, r] = [dock.offsetWidth, bar.offsetWidth, inGrid(left), inGrid(right)];
  // The window loses k columns: tmux takes them from both panes, half each,
  // and the right pane's far edge stays put.
  return (k) => {
    const [a, b] = [Math.ceil(k / 2), Math.floor(k / 2)];
    return [
      [dock, { width: px(d + k * cw) }],
      [bar, { width: px(c + k * cw) }],
      [left, { left: px(l.left + k * cw), width: px(l.width - a * cw) }],
      [right, { left: px(r.left + b * cw), width: px(r.width - b * cw) }],
    ];
  };
};

export const DRAG_DEMOS: DemoEntry[] = [
  single(
    {
      id: 'divider-drag',
      name: 'Divider drag',
      area: 'Panes',
      when: 'A divider between two panes is dragged: the pointer takes the ew-resize shape, and the panes take each whole cell it reaches, at once.',
      source:
        '.resize-divider, .pane-layout-resizing (styles/pane-layout.css); components/ResizeDividers.tsx',
      timing: DRAG_FOLLOW,
      checked: 'documented',
    },
    dragSteps(['drag right', 'drag back'], 'divider-drag', dividerEnds, dividerCells),
    { kind: 'desk', pointer: 'ew-resize' },
    (s) => putPointer(s, dividerEnds(s)[0]),
  ),
  single(
    {
      id: 'sidebar-drag',
      name: 'Sidebar edge drag',
      area: 'Sidebars',
      when: 'The open left sidebar’s edge is dragged: its column follows the pointer a cell at a time (16 to 120 cells), its handle lit, and the panes give it the room. The width is kept on release (`@tmuxy-sidebar-cols`).',
      source:
        'SidebarResizeHandle.tsx; .sidebar-resize-handle (styles/sidebars.css); SIDEBAR_DOCK (domain/tmuxyConstants.gen.ts)',
      timing: DRAG_FOLLOW,
      checked: 'documented',
    },
    dragSteps(['drag wider', 'drag back'], 'sidebar-drag', edgeEnds, edgeCells).map((step, i) => ({
      ...step,
      // The handle is lit while the edge is held.
      hand: (s, tl, t, at) => {
        step.hand!(s, tl, t, at);
        if (i === 0) tl.set(part(s, 'handle'), { opacity: 1 }, t);
        else tl.set(part(s, 'handle'), { opacity: 0 }, t + DRAG_FOLLOW.duration);
      },
    })),
    {
      kind: 'desk',
      scene: BESIDE_DOCK,
      body: (
        <div className="uim-piece uim-dock" data-part="dock">
          <Tree />
          <span className="uim-dock-handle" data-part="handle" />
        </div>
      ),
      pointer: 'col-resize',
    },
    // The column at the window's left edge, its width in cells; the top bar's
    // cluster docked over it (StatusBar.css `.is-docked`), ending where it ends.
    (s) => {
      const { cw } = cellOf(s);
      const dock = part(s, 'dock');
      put(dock, { width: DOCK_COLS * cw });
      const bar = cluster(s);
      bar.classList.add('uim-docked');
      put(bar, { width: DOCK_COLS * cw - boxFor(dock, bar).left });
      putPointer(s, edgeEnds(s)[0]);
    },
  ),
];
