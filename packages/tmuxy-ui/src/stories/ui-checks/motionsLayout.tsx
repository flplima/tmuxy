/**
 * The divider, focus, float, drawer and tab motions in the motion list
 * (`motionList.tsx`), each demo a cycle over plain pieces: the motion, then
 * the way back.
 */

import { at, part } from './demoParts';
import { MiniPane, Tabs } from './demoPieces';
import {
  AT_ONCE,
  DRAG_GHOST,
  DRAWER_LEFT_MOVES,
  DRAWER_SLIDE,
  FLOAT_APPEAR,
  FLOAT_HIDDEN,
  FOCUS_IN,
  FOCUS_OUT,
  SWIPE_SETTLE,
  TAB_MAKE_WAY,
  TAB_OVERVIEW,
  TRANSITION_ACTIVE,
  TRANSITION_LAYOUT,
  TRANSITION_NORMAL,
  unfold,
} from './motionReference';
import { back, land, move, single, type DemoEntry, type Step } from './motionEntry';

const SAME_WAY_BACK = 'the same transition, the other way';
const UNMOUNTED = 'it is unmounted, with no leaving animation: lands at once';
const FINGER = 'it follows the finger, at no pace of the app’s: drawn at once';

/** A piece's `key` from `from` to `to` on `timing`, and back on the same transition. */
function there(
  part_: string,
  key: string,
  ends: [number, number],
  timing: Step<HTMLElement>['timing'],
  [go, ret]: [string, string],
  motion: string,
): Step<HTMLElement>[] {
  const moves = { [key]: { from: ends[0], to: ends[1] } };
  return [
    { label: go, timing, motion, play: (s, tl, t) => move(tl, part(s, part_), moves, timing, t) },
    {
      label: ret,
      timing,
      note: SAME_WAY_BACK,
      play: (s, tl, t) => move(tl, part(s, part_), back(moves), timing, t),
    },
  ];
}

export const LAYOUT_DEMOS: DemoEntry[] = [
  single(
    {
      id: 'divider',
      name: 'Divider moves',
      area: 'Panes',
      when: 'A divider takes a new place after a resize that is not a drag.',
      source: '--transition-layout (styles.css); .resize-divider (styles/pane-layout.css)',
      timing: TRANSITION_LAYOUT,
      checked: 'app',
    },
    there('divider', 'left', [140, 210], TRANSITION_LAYOUT, ['move', 'move back'], 'divider'),
    <>
      <MiniPane name="a" box={at(8, 8, 344, 134)} />
      <div className="uim-piece uim-divider" data-part="divider" style={{ top: 8, height: 134 }} />
    </>,
  ),
  single(
    {
      id: 'focus',
      name: 'Focus cue',
      area: 'Panes',
      when: 'The keyboard moves to another pane (or the right sidebar): its text brightens, the one left dims. The outline itself snaps.',
      source:
        '--transition-active, --inactive-pane-opacity (styles.css); .pane-layout-item .pane-content (styles/pane-layout.css); styles/sidebars.css',
      timing: TRANSITION_ACTIVE,
      checked: 'app',
    },
    [
      ['focus right', FOCUS_OUT, FOCUS_IN],
      ['focus back', FOCUS_IN, FOCUS_OUT],
    ].map(([label, a, b], i) => ({
      label: label as string,
      timing: TRANSITION_ACTIVE,
      ...(i === 0 ? { motion: 'focus' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        move(tl, part(s, 'a-text'), a as typeof FOCUS_IN, TRANSITION_ACTIVE, t);
        move(tl, part(s, 'b-text'), b as typeof FOCUS_IN, TRANSITION_ACTIVE, t);
      },
    })),
    <>
      <MiniPane name="a" box={at(8, 8, 168, 134)} text="$ make" />
      <MiniPane name="b" on box={at(184, 8, 168, 134)} text="$ git status" />
    </>,
  ),
  single(
    {
      id: 'drag-ghost',
      name: 'Drop ghost',
      area: 'Panes',
      when: 'A pane dragged by its header moves over a drop target: the ghost glides to the half it would land in.',
      source: '.pane-drag-ghost (styles/pane-layout.css)',
      timing: DRAG_GHOST,
      checked: 'documented',
    },
    there('ghost', 'left', [8, 180], DRAG_GHOST, ['right half', 'left half'], 'drag-ghost'),
    <>
      <MiniPane name="a" box={at(8, 8, 344, 134)} />
      <div className="uim-piece uim-wash" data-part="ghost" style={at(8, 30, 172, 112)} />
    </>,
  ),
  single(
    {
      id: 'float-appear',
      name: 'Float appears',
      area: 'Floats and drawers',
      when: '`tmuxy pane float` opens a float: it fades in and unfolds from 85% of its height. Closed, it goes at once.',
      source: 'float-appear (components/FloatPane.css)',
      timing: FLOAT_APPEAR,
      checked: 'app',
    },
    [
      {
        label: 'appear',
        timing: FLOAT_APPEAR,
        motion: 'float-appear',
        play: (s, tl, t) => unfold(tl, part(s, 'float'), FLOAT_APPEAR, t),
      },
      {
        label: 'close',
        timing: AT_ONCE,
        note: UNMOUNTED,
        play: (s, tl, t) => tl.set(part(s, 'float'), FLOAT_HIDDEN, t),
      },
    ],
    <MiniPane name="float" on box={at(60, 20, 240, 110)} />,
  ),
  single(
    {
      id: 'drawer',
      name: 'Drawer slides in',
      area: 'Floats and drawers',
      when: 'A drawer opens (`tmuxy pane float --left`, or right, top, bottom): it slides in from its edge. Closed, it goes at once.',
      source: 'slide-in-left, -right, -top, -bottom (components/FloatPane.css)',
      timing: DRAWER_SLIDE,
      checked: 'app',
    },
    [
      {
        label: 'slide in',
        timing: DRAWER_SLIDE,
        motion: 'drawer',
        play: (s, tl, t) => move(tl, part(s, 'drawer'), DRAWER_LEFT_MOVES, DRAWER_SLIDE, t),
      },
      {
        label: 'close',
        timing: AT_ONCE,
        note: UNMOUNTED,
        play: (s, tl, t) => land(tl, part(s, 'drawer'), DRAWER_LEFT_MOVES, t),
      },
    ],
    <MiniPane name="drawer" on box={at(0, 0, 150, 150)} />,
  ),
  single(
    {
      id: 'make-way',
      name: 'Tabs make way',
      area: 'Tabs',
      when: 'A tab is dragged along the strip: the tab it passes steps aside, and back if the drag goes back.',
      source: '.tab-name.is-making-way (components/WindowTabs.css)',
      timing: TAB_MAKE_WAY,
      checked: 'documented',
    },
    [0, 1].map((i) => ({
      label: i === 0 ? 'step aside' : 'step back',
      timing: TAB_MAKE_WAY,
      ...(i === 0 ? { motion: 'make-way' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        const width = part(s, 'charlie').offsetWidth;
        const moves = { translateX: { from: 0, to: width } };
        move(tl, part(s, 'bravo'), i === 0 ? moves : back(moves), TAB_MAKE_WAY, t);
      },
    })),
    <Tabs />,
  ),
  single(
    {
      id: 'tab-preview',
      name: 'Tab preview glides',
      area: 'Tabs',
      when: 'The pointer moves from one tab to the next while a tab preview is open.',
      source: '--transition-normal (styles.css); .tab-preview (components/TabPreview.css)',
      timing: TRANSITION_NORMAL,
      checked: 'app',
    },
    ['bravo', 'alpha'].map((to, i) => ({
      label: `to ${to}`,
      timing: TRANSITION_NORMAL,
      ...(i === 0 ? { motion: 'tab-preview' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        const ends = [part(s, 'alpha').offsetLeft, part(s, 'bravo').offsetLeft];
        const [from, end] = i === 0 ? ends : ends.reverse();
        move(tl, part(s, 'preview'), { left: { from, to: end } }, TRANSITION_NORMAL, t);
      },
    })),
    <>
      <Tabs />
      <div
        className="uim-piece uim-surface"
        data-part="preview"
        style={{ top: 44, width: 150, height: 90 }}
      />
    </>,
  ),
  single(
    {
      id: 'overview',
      name: 'Tab Overview',
      area: 'Tabs',
      when: 'The Tab Overview opens: the grid shrinks into its card (and grows back when a card is picked).',
      source: '--tab-overview-motion (styles/tab-overview.css); components/TabOverview.tsx',
      timing: TAB_OVERVIEW,
      checked: 'documented',
    },
    [0, 1].map((i) => {
      const moves = {
        scale: { from: 1, to: 0.45 },
        translateX: { from: 0, to: -90 },
        translateY: { from: 0, to: -38 },
      };
      return {
        label: i === 0 ? 'open' : 'pick a card',
        timing: TAB_OVERVIEW,
        ...(i === 0 ? { motion: 'overview' } : { note: SAME_WAY_BACK }),
        play: (s, tl, t) =>
          move(tl, part(s, 'grid'), i === 0 ? moves : back(moves), TAB_OVERVIEW, t),
      } satisfies Step<HTMLElement>;
    }),
    <div className="uim-piece" data-part="grid" style={at(8, 8, 344, 134)}>
      <MiniPane name="a" box={at(0, 0, 170, 134)} />
      <MiniPane name="b" on box={at(174, 0, 170, 134)} />
    </div>,
  ),
  single(
    {
      id: 'swipe',
      name: 'Swipe settles',
      area: 'Tabs',
      when: 'A finger lets go of a swipe between tabs (or between the phone’s bottom views): the rest of the way, 90 to 320ms by its speed.',
      source:
        'SWIPE_EASING, swipeSettleMs (machines/gestures/gestures.ts); components/gestures/GestureStage.tsx; components/phone/PhoneBottomView.tsx',
      timing: SWIPE_SETTLE,
      checked: 'documented',
    },
    (
      [
        ['drag', AT_ONCE, 0, -120],
        ['settle', SWIPE_SETTLE, -120, -360],
        ['drag back', AT_ONCE, -360, -240],
        ['settle back', SWIPE_SETTLE, -240, 0],
      ] as const
    ).map(([label, timing, from, to], i) => ({
      label,
      timing,
      ...(i === 1 ? { motion: 'swipe' } : { note: timing === AT_ONCE ? FINGER : SAME_WAY_BACK }),
      play: (s, tl, t) =>
        timing === AT_ONCE
          ? tl.set(part(s, 'track'), { translateX: to }, t)
          : move(tl, part(s, 'track'), { translateX: { from, to } }, timing, t),
    })),
    <div className="uim-piece" data-part="track" style={at(0, 0, 720, 150)}>
      <MiniPane name="a" box={at(8, 8, 344, 134)} text="$ tab one" />
      <MiniPane name="b" on box={at(368, 8, 344, 134)} text="$ tab two" />
    </div>,
  ),
];
