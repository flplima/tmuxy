/**
 * The divider, focus, float, drawer and tab motions in the motion list
 * (`motionList.tsx`), each demo a cycle over the whole mock (`mockStages.tsx`),
 * its piece where the app draws it: the motion, then the way back. The focus
 * cue and the float play their proposals (`proposalSteps.ts`): the mock is
 * ahead of the app there.
 */

import { part } from './demoParts';
import {
  boxFor,
  cellOf,
  DESK,
  DESK_LEFT,
  find,
  FLOAT_SCENE,
  pane,
  put,
  tab,
  Tree,
  underTab,
} from './mockStages';
import { MENU_ROOT, PhoneMenuPage } from './PhoneMock';
import { FLOAT_PROPOSED, FOCUS_PROPOSED } from './proposalSteps';
import { relativeBox } from './drawnCompare';
import {
  AT_ONCE,
  DRAG_GHOST,
  DRAWER_LEFT_MOVES,
  DRAWER_SLIDE,
  FLOAT_APPEAR,
  FLOAT_HIDDEN,
  SWIPE_SETTLE,
  TAB_MAKE_WAY,
  TAB_OVERVIEW,
  TRANSITION_ACTIVE,
  TRANSITION_LAYOUT,
  TRANSITION_NORMAL,
  type Moves,
} from './motionReference';
import { FLOAT_OPEN, FOCUS_CUE } from './motionProposals';
import { back, land, move, single, type DemoEntry, type Step } from './motionEntry';

const SAME_WAY_BACK = 'the same transition, the other way';
const UNMOUNTED = 'it is unmounted, with no leaving animation: lands at once';
const FINGER = 'it follows the finger, at no pace of the app’s: drawn at once';

/** A piece moved by `moves` (measured on the stage) on `timing`, and back on the same transition. */
function there(
  name: (s: HTMLElement) => HTMLElement,
  moves: (s: HTMLElement) => Moves,
  timing: Step<HTMLElement>['timing'],
  [go, ret]: [string, string],
  motion: string,
): Step<HTMLElement>[] {
  return [
    { label: go, timing, motion, play: (s, tl, t) => move(tl, name(s), moves(s), timing, t) },
    {
      label: ret,
      timing,
      note: SAME_WAY_BACK,
      play: (s, tl, t) => move(tl, name(s), back(moves(s)), timing, t),
    },
  ];
}

const sideways = (to: number): Moves => ({ translateX: { from: 0, to } });

const centreX = (s: HTMLElement, name: string) => {
  const t = relativeBox(tab(s, name), s);
  return t.left + t.width / 2;
};

/** The Tab Overview's cards, one per tab, the current one's frame where the panes shrink to. */
const Overview = () => (
  <div className="uim-piece uim-overview" data-part="overview">
    {DESK.tabs.map((t) => (
      <div key={t.name} className={t.active ? 'uim-overview-slot uim-on' : 'uim-overview-slot'}>
        <div className="uim-overview-head">{t.name}</div>
        <div className="uim-overview-frame" data-part={t.active ? 'frame' : undefined} />
      </div>
    ))}
  </div>
);

/** The grid's FLIP into the current tab's card: from where it rests, to the frame. */
function intoCard(s: HTMLElement): Moves {
  const grid = find(s, '.uim-grid');
  const from = relativeBox(grid, s);
  const to = relativeBox(part(s, 'frame'), s);
  return {
    translateX: { from: 0, to: to.left - from.left },
    translateY: { from: 0, to: to.top - from.top },
    scaleX: { from: 1, to: to.width / from.width },
    scaleY: { from: 1, to: to.height / from.height },
  };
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
    there(
      (s) => part(s, 'divider'),
      (s) => sideways(8 * cellOf(s).cw),
      TRANSITION_LAYOUT,
      ['move', 'move back'],
      'divider',
    ),
    { kind: 'desk', body: <div className="uim-piece uim-divider" data-part="divider" /> },
    // In the gutter between the two panes, their height.
    (s) => {
      const divider = part(s, 'divider');
      const [a, b] = ['%0', '%1'].map((id) => boxFor(divider, pane(s, id)));
      put(divider, { left: (a.left + a.width + b.left) / 2 - 1, top: a.top, height: a.height });
    },
  ),
  single(
    {
      id: 'focus',
      name: 'Focus cue',
      area: 'Panes',
      when: 'The keyboard moves to another pane (or the right sidebar): its text brightens, the one left dims, and the outline and the header fade with them.',
      source:
        '--transition-active, --inactive-pane-opacity (styles.css); .pane-layout-item .pane-content (styles/pane-layout.css); styles/sidebars.css',
      timing: FOCUS_CUE,
      checked: 'app',
      ahead: {
        proposal: 'proposal-focus',
        today: 'the text fades; the outline and the header switch at once',
        app: TRANSITION_ACTIVE,
      },
    },
    FOCUS_PROPOSED.map((step, i) => (i === 0 ? { ...step, motion: 'focus' } : step)),
    { kind: 'desk', layers: [DESK_LEFT] },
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
    there(
      (s) => part(s, 'ghost'),
      (s) => sideways(part(s, 'ghost').offsetWidth),
      DRAG_GHOST,
      ['right half', 'left half'],
      'drag-ghost',
    ),
    { kind: 'desk', body: <div className="uim-piece uim-ghost" data-part="ghost" /> },
    // Over the left half of the right pane, the drop target.
    (s) => {
      const ghost = part(s, 'ghost');
      const b = boxFor(ghost, pane(s, '%1'));
      put(ghost, { left: b.left, top: b.top, width: b.width / 2, height: b.height });
    },
  ),
  single(
    {
      id: 'float-appear',
      name: 'Float appears',
      area: 'Floats and drawers',
      when: '`tmuxy pane float` opens a float: it fades in from a little short of its size. Closed, it fades out to that size, faster.',
      source: 'float-appear (components/FloatPane.css)',
      timing: FLOAT_OPEN,
      checked: 'app',
      ahead: {
        proposal: 'proposal-float',
        today: `unfolds from ${FLOAT_HIDDEN.scaleY * 100}% of its height; closes at once`,
        app: FLOAT_APPEAR,
      },
    },
    FLOAT_PROPOSED.map((step, i) => (i === 0 ? { ...step, motion: 'float-appear' } : step)),
    { kind: 'desk', scene: FLOAT_SCENE },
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
    {
      kind: 'desk',
      body: (
        <div className="uim-piece uim-drawer" data-part="drawer">
          <div className="uim-drawer-head">logs</div>
          <div className="uim-drawer-text">
            {'$ tail -f app.log\nGET /api 200 4ms\nGET /api 200 3ms'}
          </div>
        </div>
      ),
    },
  ),
  single(
    {
      id: 'make-way',
      name: 'Tabs make way',
      area: 'Tabs',
      when: 'A tab is dragged along the strip: the tab it passes steps aside, and back if the drag goes back. The dragged tab follows the pointer.',
      source: '.tab-name.is-making-way (components/WindowTabs.css)',
      timing: TAB_MAKE_WAY,
      checked: 'documented',
    },
    [0, 1].map((i) => ({
      label: i === 0 ? 'step aside' : 'step back',
      timing: TAB_MAKE_WAY,
      ...(i === 0 ? { motion: 'make-way' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        const [bravo, charlie] = [tab(s, 'bravo'), tab(s, 'charlie')];
        const end = (el: HTMLElement) => el.offsetLeft + el.offsetWidth;
        const aside = sideways(end(charlie) - end(bravo));
        // The dragged tab follows the pointer, at once, onto the tab it passes, and back.
        tl.set(charlie, { translateX: i === 0 ? bravo.offsetLeft - charlie.offsetLeft : 0 }, t);
        move(tl, bravo, i === 0 ? aside : back(aside), TAB_MAKE_WAY, t);
      },
    })),
    { kind: 'desk' },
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
    there(
      (s) => part(s, 'preview'),
      (s) => sideways(centreX(s, 'bravo') - centreX(s, 'alpha')),
      TRANSITION_NORMAL,
      ['to bravo', 'to alpha'],
      'tab-preview',
    ),
    {
      kind: 'desk',
      over: (
        <div className="uim-piece uim-preview" data-part="preview">
          <div className="uim-preview-frame" />
        </div>
      ),
    },
    (s) => underTab(s, part(s, 'preview'), 'alpha'),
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
    [0, 1].map((i) => ({
      label: i === 0 ? 'open' : 'pick a card',
      timing: TAB_OVERVIEW,
      ...(i === 0 ? { motion: 'overview' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        const moves = intoCard(s);
        move(tl, find(s, '.uim-grid'), i === 0 ? moves : back(moves), TAB_OVERVIEW, t);
        // The overview is there at once, and gone once the grid is back.
        const at = i === 0 ? t : t + TAB_OVERVIEW.duration;
        tl.set(part(s, 'overview'), { opacity: i === 0 ? 1 : 0 }, at);
      },
    })),
    { kind: 'desk', body: <Overview /> },
    // Each card's frame has the grid's shape (TabOverview's `--tab-overview-aspect`).
    (s) => {
      const grid = find(s, '.uim-grid');
      for (const frame of s.querySelectorAll<HTMLElement>('.uim-overview-frame'))
        frame.style.aspectRatio = `${grid.offsetWidth} / ${grid.offsetHeight}`;
    },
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
        ['drag', AT_ONCE, 0, -1 / 3],
        ['settle', SWIPE_SETTLE, -1 / 3, -1],
        ['drag back', AT_ONCE, -1, -2 / 3],
        ['settle back', SWIPE_SETTLE, -2 / 3, 0],
      ] as const
    ).map(([label, timing, from, to], i) => ({
      label,
      timing,
      ...(i === 1 ? { motion: 'swipe' } : { note: timing === AT_ONCE ? FINGER : SAME_WAY_BACK }),
      play: (s, tl, t) => {
        const track = part(s, 'track');
        const w = track.offsetWidth;
        if (timing === AT_ONCE) tl.set(track, { translateX: to * w }, t);
        else move(tl, track, { translateX: { from: from * w, to: to * w } }, timing, t);
      },
    })),
    {
      kind: 'phone',
      view: (
        <div className="uim-phone-track" data-part="track">
          <PhoneMenuPage title="Menu" rows={MENU_ROOT} name="menu" />
          <div className="uim-phone-menu">
            <Tree />
          </div>
        </div>
      ),
    },
  ),
];
