/**
 * The sidebar, menu, tooltip and toast motions in the motion list
 * (`motionList.tsx`), each demo a cycle over plain pieces: the motion, then
 * the way back. A menu opening, turning from the tab preview into a menu,
 * and closing are one cycle.
 */

import { at, MENU_BOX, part } from './demoParts';
import { Menu, MiniPane } from './demoPieces';
import {
  AT_ONCE,
  MENU_IN,
  MENU_OUT,
  PEEK_BACKDROP,
  PEEK_MOVES,
  SIDEBAR_PEEK,
  TOAST_IN,
  TOAST_MOVES,
  TOOLTIP_MOVES,
  TRANSITION_FAST,
  TRANSITION_NORMAL,
  type Moves,
} from './motionReference';
import {
  back,
  land,
  move,
  pieceDemo,
  single,
  type DemoEntry,
  type MotionEntry,
  type Step,
} from './motionEntry';

const UNMOUNTED = 'it is unmounted, with no leaving animation: lands at once';
const FLOATING = 'components/floating/FloatingSurface.css';

/** A piece coming in on `moves`, then gone at once. */
const inThenGone = (
  name: string,
  moves: Moves,
  timing: Step<HTMLElement>['timing'],
  [come, go]: [string, string],
  motion: string,
): Step<HTMLElement>[] => [
  { label: come, timing, motion, play: (s, tl, t) => move(tl, part(s, name), moves, timing, t) },
  {
    label: go,
    timing: AT_ONCE,
    note: UNMOUNTED,
    play: (s, tl, t) => land(tl, part(s, name), moves, t),
  },
];

const MENU_OPEN: MotionEntry = {
  id: 'menu-open',
  name: 'Menu opens',
  area: 'Menus and tooltips',
  when: 'Any menu opens (the app menu, a pane header’s, the session switcher), and the tab preview.',
  source: `--transition-normal (styles.css); floating-surface-in (${FLOATING})`,
  timing: TRANSITION_NORMAL,
  checked: 'app',
};

const MENU_MORPH: MotionEntry = {
  id: 'menu-morph',
  name: 'Preview becomes a menu',
  area: 'Menus and tooltips',
  when: 'A tab is right-clicked while its preview shows: the menu grows out of the preview’s box.',
  source: `--transition-normal (styles.css); floating-surface-morph (${FLOATING}); components/floating/MenuPanel.tsx`,
  timing: TRANSITION_NORMAL,
  checked: 'documented',
};

const MENU_CLOSE: MotionEntry = {
  id: 'menu-close',
  name: 'Menu closes',
  area: 'Menus and tooltips',
  when: 'A menu or the tab preview is dismissed: it fades and rises 6px, then goes.',
  source: `--transition-normal (styles.css); floating-surface-out (${FLOATING}); components/floating/useFloatingSurface.ts`,
  timing: TRANSITION_NORMAL,
  checked: 'app',
};

/** The tab preview's card, where the menu grows from. */
const CARD = at(30, 40, 150, 90);

/** `floating-surface-morph`: from the card's box (offsets and scales as Menu.tsx measures them), at 0.35. */
const MORPH: Moves = {
  translateX: { from: CARD.left - MENU_BOX.left, to: 0 },
  translateY: { from: CARD.top - MENU_BOX.top, to: 0 },
  scaleX: { from: CARD.width / MENU_BOX.width, to: 1 },
  scaleY: { from: CARD.height / MENU_BOX.height, to: 1 },
  opacity: { from: 0.35, to: 1 },
};

/** The menu before it is mounted, and once it has gone. */
const MENU_ABSENT = { opacity: 0, translateX: 0, translateY: 0, scaleX: 1, scaleY: 1 };

const menuDemo = pieceDemo({
  id: 'menu',
  name: 'Menu opens, grows out of the preview, closes',
  motions: [MENU_OPEN, MENU_MORPH, MENU_CLOSE],
  steps: [
    {
      label: 'preview opens',
      timing: TRANSITION_NORMAL,
      motion: 'menu-open',
      play: (s, tl, t) => {
        move(tl, part(s, 'card'), MENU_IN, TRANSITION_NORMAL, t);
        // The menu is not there yet: held as it is, or the morph's first frame would show early.
        tl.set(part(s, 'menu'), MENU_ABSENT, t);
      },
    },
    {
      label: 'becomes a menu',
      timing: TRANSITION_NORMAL,
      motion: 'menu-morph',
      play: (s, tl, t) => {
        land(tl, part(s, 'card'), MENU_IN, t);
        move(tl, part(s, 'menu'), MORPH, TRANSITION_NORMAL, t);
      },
    },
    {
      label: 'close',
      timing: TRANSITION_NORMAL,
      motion: 'menu-close',
      play: (s, tl, t) => {
        move(tl, part(s, 'menu'), MENU_OUT, TRANSITION_NORMAL, t);
        // Gone once it has left: unmounted, as it was before the morph.
        tl.set(part(s, 'menu'), MENU_ABSENT, t + TRANSITION_NORMAL.duration);
      },
    },
  ],
  stage: (
    <>
      <div className="uim-piece uim-surface" data-part="card" style={{ ...CARD, opacity: 0 }} />
      <Menu style={{ opacity: 0, transformOrigin: 'top left' }} />
    </>
  ),
});

export const CHROME_DEMOS: DemoEntry[] = [
  single(
    {
      id: 'sidebar-peek',
      name: 'Sidebar peeks',
      area: 'Sidebars',
      when: 'A closed sidebar is peeked: the backdrop fades in, the column slides in 24px. The peek ends at once.',
      source: 'sidebar-peek-fade, sidebar-peek-slide-left, -right (styles/sidebars.css)',
      timing: SIDEBAR_PEEK,
      checked: 'documented',
    },
    [
      {
        label: 'peek',
        timing: SIDEBAR_PEEK,
        motion: 'sidebar-peek',
        play: (s, tl, t) => {
          move(tl, part(s, 'backdrop'), PEEK_BACKDROP, SIDEBAR_PEEK, t);
          move(tl, part(s, 'column'), PEEK_MOVES, SIDEBAR_PEEK, t);
        },
      },
      {
        label: 'leave',
        timing: AT_ONCE,
        note: UNMOUNTED,
        play: (s, tl, t) => {
          land(tl, part(s, 'backdrop'), PEEK_BACKDROP, t);
          land(tl, part(s, 'column'), PEEK_MOVES, t);
        },
      },
    ],
    <>
      <MiniPane name="a" box={at(8, 8, 344, 134)} />
      <div className="uim-piece uim-backdrop" data-part="backdrop" />
      <div className="uim-piece uim-surface" data-part="column" style={at(0, 0, 130, 150)}>
        <div className="uim-menu-item">alpha</div>
        <div className="uim-menu-item">bravo</div>
      </div>
    </>,
  ),
  single(
    {
      id: 'tree-fold',
      name: 'Tree folds',
      area: 'Sidebars',
      when: 'A tab’s row in the sidebar tree is folded (or unfolded): its pane rows close up and fade.',
      source: '--transition-normal (styles.css); .sidebar-tree-children (styles/sidebar-tree.css)',
      timing: TRANSITION_NORMAL,
      checked: 'documented',
    },
    [0, 1].map((i) => ({
      label: i === 0 ? 'fold' : 'unfold',
      timing: TRANSITION_NORMAL,
      ...(i === 0 ? { motion: 'tree-fold' } : { note: 'the same transition, the other way' }),
      play: (s, tl, t) => {
        const children = part(s, 'children');
        const moves: Moves = {
          height: { from: children.offsetHeight, to: 0 },
          opacity: { from: 1, to: 0 },
        };
        move(tl, children, i === 0 ? moves : back(moves), TRANSITION_NORMAL, t);
      },
    })),
    <div className="uim-piece uim-surface" style={at(8, 8, 200, 134)}>
      <div className="uim-menu-item">▾ alpha</div>
      <div data-part="children" style={{ overflow: 'hidden' }}>
        <div className="uim-menu-item"> bash</div>
        <div className="uim-menu-item"> vim</div>
      </div>
      <div className="uim-menu-item">▸ bravo</div>
    </div>,
  ),
  menuDemo,
  single(
    {
      id: 'tooltip',
      name: 'Tooltip appears',
      area: 'Menus and tooltips',
      when: 'The pointer rests on a control for 400ms. When it leaves, the tooltip goes at once.',
      source: '--transition-fast (styles.css); tooltip-in (components/Tooltip.css)',
      timing: TRANSITION_FAST,
      checked: 'app',
    },
    inThenGone('tip', TOOLTIP_MOVES, TRANSITION_FAST, ['appear', 'leave'], 'tooltip'),
    <div
      className="uim-piece uim-surface uim-menu-item"
      data-part="tip"
      style={{ left: 120, top: 60 }}
    >
      Split right
    </div>,
  ),
  single(
    {
      id: 'toast',
      name: 'Toast comes in',
      area: 'Toasts',
      when: 'A notice is posted (a copy, an error): it fades in from 8px to the right. It leaves at once.',
      source: 'snackbar-in (components/Snackbar.css)',
      timing: TOAST_IN,
      checked: 'app',
    },
    inThenGone('toast', TOAST_MOVES, TOAST_IN, ['come in', 'leave'], 'toast'),
    <div
      className="uim-piece uim-surface uim-menu-item"
      data-part="toast"
      style={{ right: 12, bottom: 12 }}
    >
      Copied 3 lines
    </div>,
  ),
];
