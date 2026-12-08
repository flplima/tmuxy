/**
 * The pane, float, drawer and tab motions in the motion list (`motionList.tsx`).
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import panes from '../fixtures/gen/ui-check-panes.json';
import moves from '../fixtures/gen/ui-check-moves.json';
import stack from '../fixtures/gen/ui-check-stack.json';
import zoom from '../fixtures/gen/ui-check-zoom.json';
import { at, part } from './demoParts';
import { MiniPane, Tabs } from './demoPieces';
import {
  DRAWER_LEFT_MOVES,
  FOCUS_IN,
  FOCUS_OUT,
  DRAG_GHOST,
  DRAWER_SLIDE,
  FLOAT_APPEAR,
  PANE_ENTER,
  PANE_SIZE,
  PANE_ZOOM,
  SWIPE_SETTLE,
  TAB_MAKE_WAY,
  TAB_OVERVIEW,
  TRANSITION_ACTIVE,
  TRANSITION_LAYOUT,
  TRANSITION_NORMAL,
  centreOf,
  zoomFold,
  glide,
  unfold,
} from './motionReference';
import { move, piece, scene, settle, type MotionEntry } from './motionEntry';

export const PANE_MOTIONS: MotionEntry[] = [
  {
    id: 'split',
    name: 'Split',
    area: 'Panes',
    when: 'A pane is split: the new pane grows out of the one it split from, which makes room.',
    source:
      '--transition-pane-enter (styles.css); .pane-entering, .pane-shifting (styles/pane-layout.css); the FLIP in components/PaneLayoutMorph.ts',
    timing: PANE_ENTER,
    checked: 'app',
    Demo: scene('split', 'Split', asFixture(panes), 'one', 'side-by-side', (m, tl) => {
      settle(['%0'], PANE_ENTER)(m, tl);
      glide(tl, m.el('new'), { ...m.before('%0')!, opacity: 0 }, m.after('new'), PANE_ENTER);
    }),
  },
  {
    id: 'close',
    name: 'Close',
    area: 'Panes',
    when: 'A pane is closed: it is gone at once, and the panes left take its room.',
    source:
      '--transition-pane-enter (styles.css); .pane-shifting (styles/pane-layout.css); components/PaneLayoutMorph.ts',
    timing: PANE_ENTER,
    checked: 'app',
    Demo: scene(
      'close',
      'Close',
      asFixture(panes),
      'side-by-side',
      'one',
      settle(['%0'], PANE_ENTER),
    ),
  },
  {
    id: 'resize',
    name: 'Resize',
    area: 'Panes',
    when: 'A pane is resized by a command or a key (a divider drag follows the pointer instead).',
    source: '--transition-pane-size (styles.css); .pane-layout-item (styles/pane-layout.css)',
    timing: PANE_SIZE,
    checked: 'app',
    Demo: scene(
      'resize',
      'Resize',
      asFixture(moves),
      'left-active',
      'left-grown',
      settle(['%0', '%1'], PANE_SIZE),
    ),
  },
  {
    id: 'stack',
    name: 'Stack row opens',
    area: 'Panes',
    when: 'The focus moves to another row of a stack: that row opens, the one left folds to its header.',
    source: '--transition-pane-size (styles.css); .pane-layout-item (styles/pane-layout.css)',
    timing: PANE_SIZE,
    checked: 'app',
    Demo: scene(
      'stack',
      'Stack row opens',
      asFixture(stack),
      'bottom-open',
      'top-open',
      settle(['%0', '%1'], PANE_SIZE),
    ),
  },
  {
    id: 'zoom-in',
    name: 'Zoom in',
    area: 'Panes',
    when: 'A pane is zoomed: it grows to fill the grid, the others fold into the grid’s centre, shrinking to 0.4 and fading.',
    source:
      '--transition-pane-zoom, --zoom-collapse-scale (styles.css); .pane-zoom-collapsing (styles/pane-layout.css); flipZoom in components/paneWrapperHooks.ts',
    timing: PANE_ZOOM,
    checked: 'app',
    Demo: scene('zoom-in', 'Zoom in', asFixture(zoom), 'two', 'zoomed', (m, tl) => {
      settle(['%1'], PANE_ZOOM)(m, tl);
      const grid = centreOf(m.after('%1'));
      zoomFold(tl, m.el('%0'), m.before('%0')!, grid, PANE_ZOOM, 'in');
    }),
  },
  {
    id: 'zoom-out',
    name: 'Zoom out',
    area: 'Panes',
    when: 'The zoom is undone: the pane shrinks back, the others unfold out of the grid’s centre, from 0.4, and fade in.',
    source:
      '--transition-pane-zoom (styles.css); .pane-zoom-expanding (styles/pane-layout.css); components/paneWrapperHooks.ts',
    timing: PANE_ZOOM,
    checked: 'app',
    Demo: scene('zoom-out', 'Zoom out', asFixture(zoom), 'zoomed', 'two', (m, tl) => {
      settle(['%1'], PANE_ZOOM)(m, tl);
      const grid = centreOf(m.before('%1')!);
      zoomFold(tl, m.el('%0'), m.after('%0'), grid, PANE_ZOOM, 'out');
    }),
  },
  {
    id: 'divider',
    name: 'Divider moves',
    area: 'Panes',
    when: 'A divider takes a new place after a resize that is not a drag.',
    source: '--transition-layout (styles.css); .resize-divider (styles/pane-layout.css)',
    timing: TRANSITION_LAYOUT,
    checked: 'app',
    Demo: piece(
      'divider',
      'Divider moves',
      (stage, tl) =>
        move(tl, part(stage, 'divider'), { left: { from: 140, to: 210 } }, TRANSITION_LAYOUT),
      <>
        <MiniPane name="a" box={at(8, 8, 344, 134)} />
        <div
          className="uim-piece uim-divider"
          data-part="divider"
          style={{ top: 8, height: 134 }}
        />
      </>,
    ),
  },
  {
    id: 'focus',
    name: 'Focus cue',
    area: 'Panes',
    when: 'The keyboard moves to another pane (or the right sidebar): its text brightens, the one left dims. The outline itself snaps.',
    source:
      '--transition-active, --inactive-pane-opacity (styles.css); .pane-layout-item .pane-content (styles/pane-layout.css); styles/sidebars.css',
    timing: TRANSITION_ACTIVE,
    checked: 'app',
    Demo: piece(
      'focus',
      'Focus cue',
      (stage, tl) => {
        move(tl, part(stage, 'a-text'), FOCUS_OUT, TRANSITION_ACTIVE);
        move(tl, part(stage, 'b-text'), FOCUS_IN, TRANSITION_ACTIVE);
      },
      <>
        <MiniPane name="a" box={at(8, 8, 168, 134)} text="$ make" />
        <MiniPane name="b" on box={at(184, 8, 168, 134)} text="$ git status" />
      </>,
    ),
  },
  {
    id: 'drag-ghost',
    name: 'Drop ghost',
    area: 'Panes',
    when: 'A pane dragged by its header moves over a drop target: the ghost glides to the half it would land in.',
    source: '.pane-drag-ghost (styles/pane-layout.css)',
    timing: DRAG_GHOST,
    checked: 'documented',
    Demo: piece(
      'drag-ghost',
      'Drop ghost',
      (stage, tl) => move(tl, part(stage, 'ghost'), { left: { from: 8, to: 180 } }, DRAG_GHOST),
      <>
        <MiniPane name="a" box={at(8, 8, 344, 134)} />
        <div className="uim-piece uim-wash" data-part="ghost" style={at(8, 30, 172, 112)} />
      </>,
    ),
  },
  {
    id: 'float-appear',
    name: 'Float appears',
    area: 'Floats and drawers',
    when: '`tmuxy pane float` opens a float: it fades in and unfolds from 85% of its height.',
    source: 'float-appear (components/FloatPane.css)',
    timing: FLOAT_APPEAR,
    checked: 'app',
    Demo: piece(
      'float-appear',
      'Float appears',
      (stage, tl) => unfold(tl, part(stage, 'float'), FLOAT_APPEAR),
      <MiniPane name="float" on box={at(60, 20, 240, 110)} />,
    ),
  },
  {
    id: 'drawer',
    name: 'Drawer slides in',
    area: 'Floats and drawers',
    when: 'A drawer opens (`tmuxy pane float --left`, or right, top, bottom): it slides in from its edge.',
    source: 'slide-in-left, -right, -top, -bottom (components/FloatPane.css)',
    timing: DRAWER_SLIDE,
    checked: 'app',
    Demo: piece(
      'drawer',
      'Drawer slides in',
      (stage, tl) => move(tl, part(stage, 'drawer'), DRAWER_LEFT_MOVES, DRAWER_SLIDE),
      <MiniPane name="drawer" on box={at(0, 0, 150, 150)} />,
    ),
  },
  {
    id: 'make-way',
    name: 'Tabs make way',
    area: 'Tabs',
    when: 'A tab is dragged along the strip: the tab it passes steps aside.',
    source: '.tab-name.is-making-way (components/WindowTabs.css)',
    timing: TAB_MAKE_WAY,
    checked: 'documented',
    Demo: piece(
      'make-way',
      'Tabs make way',
      (stage, tl) => {
        const width = part(stage, 'charlie').offsetWidth;
        move(tl, part(stage, 'bravo'), { translateX: { from: 0, to: width } }, TAB_MAKE_WAY);
      },
      <Tabs />,
    ),
  },
  {
    id: 'tab-preview',
    name: 'Tab preview glides',
    area: 'Tabs',
    when: 'The pointer moves from one tab to the next while a tab preview is open.',
    source: '--transition-normal (styles.css); .tab-preview (components/TabPreview.css)',
    timing: TRANSITION_NORMAL,
    checked: 'app',
    Demo: piece(
      'tab-preview',
      'Tab preview glides',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'preview'),
          { left: { from: part(stage, 'alpha').offsetLeft, to: part(stage, 'bravo').offsetLeft } },
          TRANSITION_NORMAL,
        ),
      <>
        <Tabs />
        <div
          className="uim-piece uim-surface"
          data-part="preview"
          style={{ top: 44, width: 150, height: 90 }}
        />
      </>,
    ),
  },
  {
    id: 'overview',
    name: 'Tab Overview',
    area: 'Tabs',
    when: 'The Tab Overview opens: the grid shrinks into its card (and grows back when a card is picked).',
    source: '--tab-overview-motion (styles/tab-overview.css); components/TabOverview.tsx',
    timing: TAB_OVERVIEW,
    checked: 'documented',
    Demo: piece(
      'overview',
      'Tab Overview',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'grid'),
          {
            scale: { from: 1, to: 0.45 },
            translateX: { from: 0, to: -90 },
            translateY: { from: 0, to: -38 },
          },
          TAB_OVERVIEW,
        ),
      <div className="uim-piece" data-part="grid" style={at(8, 8, 344, 134)}>
        <MiniPane name="a" box={at(0, 0, 170, 134)} />
        <MiniPane name="b" on box={at(174, 0, 170, 134)} />
      </div>,
    ),
  },
  {
    id: 'swipe',
    name: 'Swipe settles',
    area: 'Tabs',
    when: 'A finger lets go of a swipe between tabs (or between the phone’s bottom views): the rest of the way, 90 to 320ms by its speed.',
    source:
      'SWIPE_EASING, swipeSettleMs (machines/gestures/gestures.ts); components/gestures/GestureStage.tsx; components/phone/PhoneBottomView.tsx',
    timing: SWIPE_SETTLE,
    checked: 'documented',
    Demo: piece(
      'swipe',
      'Swipe settles',
      (stage, tl) =>
        move(tl, part(stage, 'track'), { translateX: { from: -120, to: -360 } }, SWIPE_SETTLE),
      <div className="uim-piece" data-part="track" style={at(0, 0, 720, 150)}>
        <MiniPane name="a" box={at(8, 8, 344, 134)} text="$ tab one" />
        <MiniPane name="b" on box={at(368, 8, 344, 134)} text="$ tab two" />
      </div>,
    ),
  },
];
