/**
 * The sidebar, menu, tooltip and toast motions in the motion list
 * (`motionList.tsx`), each demo a cycle over the whole mock
 * (`mockStages.tsx`), its piece where the app draws it: the motion, then the
 * way back. A menu opening, turning from the tab preview into a menu, and
 * closing are one cycle.
 */

import { Fragment } from 'react';
import { part } from './demoParts';
import { boxFor, find, put, tab, Tree, underTab } from './mockStages';
import { relativeBox } from './drawnCompare';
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

/** A tab's context menu (`menu.tab`), a divider between its groups. */
const TAB_MENU = [
  ['New Tab', 'Show All Tabs'],
  ['Next Tab', 'Previous Tab', 'Last Tab'],
  ['Stacked Panes', 'Rename Tab'],
  ['Close Tab'],
];

/** `floating-surface-morph`: from the card's box (offsets and scales as Menu.tsx measures them), at 0.35. */
function morph(s: HTMLElement): Moves {
  const card = relativeBox(part(s, 'card'), s);
  const menu = relativeBox(part(s, 'menu'), s);
  return {
    translateX: { from: card.left - menu.left, to: 0 },
    translateY: { from: card.top - menu.top, to: 0 },
    scaleX: { from: card.width / menu.width, to: 1 },
    scaleY: { from: card.height / menu.height, to: 1 },
    opacity: { from: 0.35, to: 1 },
  };
}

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
        const moves = morph(s);
        land(tl, part(s, 'card'), MENU_IN, t);
        move(tl, part(s, 'menu'), moves, TRANSITION_NORMAL, t);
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
  stage: {
    kind: 'desk',
    over: (
      <>
        <div className="uim-piece uim-preview" data-part="card" style={{ opacity: 0 }}>
          <div className="uim-preview-frame" />
        </div>
        <div
          className="uim-piece uim-menu-list"
          data-part="menu"
          style={{ opacity: 0, transformOrigin: 'top left' }}
        >
          {TAB_MENU.map((group, i) => (
            <Fragment key={group[0]}>
              {i > 0 && <div className="uim-menu-sep" />}
              {group.map((item) => (
                <div key={item}>{item}</div>
              ))}
            </Fragment>
          ))}
        </div>
      </>
    ),
  },
  // The preview under the tab; the menu where the pointer right-clicked it, at its middle.
  place: (s) => {
    underTab(s, part(s, 'card'), 'bravo');
    const menu = part(s, 'menu');
    const t = boxFor(menu, tab(s, 'bravo'));
    put(menu, { left: t.left + t.width / 2, top: t.top + t.height / 2 });
  },
});

/** The column a peek slides in, over the pane area's left side, with the tree in it. */
const peekStage = {
  kind: 'desk',
  body: (
    <>
      <div className="uim-piece uim-peek-backdrop" data-part="backdrop" />
      <div className="uim-piece uim-peek-column" data-part="column">
        <Tree />
      </div>
    </>
  ),
} as const;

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
    peekStage,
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
    peekStage,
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
    {
      kind: 'desk',
      over: (
        <div className="uim-piece uim-tooltip" data-part="tip">
          New tab
        </div>
      ),
    },
    // Under the new tab button, centred on it, 6px below (Tooltip.tsx).
    (s) => {
      const tip = part(s, 'tip');
      const b = boxFor(tip, find(s, '[data-bar-button="new tab"]'));
      put(tip, { left: b.left + b.width / 2 - tip.offsetWidth / 2, top: b.top + b.height + 6 });
    },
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
    {
      kind: 'desk',
      over: (
        <div className="uim-piece uim-toast" data-part="toast">
          <span>Config reloaded</span>
          <span className="uim-toast-x">✕</span>
        </div>
      ),
    },
  ),
];
