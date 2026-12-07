/**
 * The sidebar, menu, toast, cursor, phone and terminal motions in the
 * motion list (`motionList.tsx`).
 */

import { at, part } from './demoParts';
import { Menu, MiniPane } from './demoPieces';
import {
  CONNECTION_SPIN,
  COPY_FLASH,
  CURSOR_BLINK,
  CURSOR_GLIDE,
  PHONE_SHEET_SETTLE,
  SCROLL_BADGE_FADE,
  SIDEBAR_PEEK,
  STATE_SPINNER,
  TOAST_IN,
  TRANSITION_FAST,
  TRANSITION_NORMAL,
} from './motionReference';
import { move, piece, type MotionEntry } from './motionEntry';

const SPINNER_FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

export const CHROME_MOTIONS: MotionEntry[] = [
  {
    id: 'sidebar-peek',
    name: 'Sidebar peeks',
    area: 'Sidebars',
    when: 'A closed sidebar is peeked: the backdrop fades in, the column slides in 24px.',
    source: 'sidebar-peek-fade, sidebar-peek-slide-left, -right (styles/sidebars.css)',
    timing: SIDEBAR_PEEK,
    checked: 'documented',
    Demo: piece(
      'sidebar-peek',
      'Sidebar peeks',
      (stage, tl) => {
        move(tl, part(stage, 'backdrop'), { opacity: { from: 0, to: 1 } }, SIDEBAR_PEEK);
        move(
          tl,
          part(stage, 'column'),
          { translateX: { from: -24, to: 0 }, opacity: { from: 0, to: 1 } },
          SIDEBAR_PEEK,
        );
      },
      <>
        <MiniPane name="a" box={at(8, 8, 344, 134)} />
        <div className="uim-piece uim-backdrop" data-part="backdrop" />
        <div className="uim-piece uim-surface" data-part="column" style={at(0, 0, 130, 150)}>
          <div className="uim-menu-item">alpha</div>
          <div className="uim-menu-item">bravo</div>
        </div>
      </>,
    ),
  },
  {
    id: 'tree-fold',
    name: 'Tree folds',
    area: 'Sidebars',
    when: 'A tab’s row in the sidebar tree is folded (or unfolded): its pane rows close up and fade.',
    source: '--transition-normal (styles.css); .sidebar-tree-children (styles/sidebar-tree.css)',
    timing: TRANSITION_NORMAL,
    checked: 'documented',
    Demo: piece(
      'tree-fold',
      'Tree folds',
      (stage, tl) => {
        const children = part(stage, 'children');
        move(
          tl,
          children,
          { height: { from: children.offsetHeight, to: 0 }, opacity: { from: 1, to: 0 } },
          TRANSITION_NORMAL,
        );
      },
      <div className="uim-piece uim-surface" style={at(8, 8, 200, 134)}>
        <div className="uim-menu-item">▾ alpha</div>
        <div data-part="children" style={{ overflow: 'hidden' }}>
          <div className="uim-menu-item"> bash</div>
          <div className="uim-menu-item"> vim</div>
        </div>
        <div className="uim-menu-item">▸ bravo</div>
      </div>,
    ),
  },
  {
    id: 'menu-open',
    name: 'Menu opens',
    area: 'Menus and tooltips',
    when: 'Any menu opens (the app menu, a pane header’s, the session switcher), and the tab preview.',
    source:
      '--transition-normal (styles.css); floating-surface-in (components/floating/FloatingSurface.css)',
    timing: TRANSITION_NORMAL,
    checked: 'documented',
    Demo: piece(
      'menu-open',
      'Menu opens',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'menu'),
          { opacity: { from: 0, to: 1 }, translateY: { from: -6, to: 0 } },
          TRANSITION_NORMAL,
        ),
      <Menu />,
    ),
  },
  {
    id: 'menu-close',
    name: 'Menu closes',
    area: 'Menus and tooltips',
    when: 'A menu or the tab preview is dismissed: it fades and rises 6px, then goes.',
    source:
      '--transition-normal (styles.css); floating-surface-out (components/floating/FloatingSurface.css); components/floating/useFloatingSurface.ts',
    timing: TRANSITION_NORMAL,
    checked: 'documented',
    Demo: piece(
      'menu-close',
      'Menu closes',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'menu'),
          { opacity: { from: 1, to: 0 }, translateY: { from: 0, to: -6 } },
          TRANSITION_NORMAL,
        ),
      <Menu />,
    ),
  },
  {
    id: 'menu-morph',
    name: 'Preview becomes a menu',
    area: 'Menus and tooltips',
    when: 'A tab is right-clicked while its preview shows: the menu grows out of the preview’s box.',
    source:
      '--transition-normal (styles.css); floating-surface-morph (components/floating/FloatingSurface.css); components/floating/MenuPanel.tsx',
    timing: TRANSITION_NORMAL,
    checked: 'documented',
    Demo: piece(
      'menu-morph',
      'Preview becomes a menu',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'menu'),
          {
            translateX: { from: -40, to: 0 },
            translateY: { from: -20, to: 0 },
            scale: { from: 0.6, to: 1 },
            opacity: { from: 0.35, to: 1 },
          },
          TRANSITION_NORMAL,
        ),
      <Menu />,
    ),
  },
  {
    id: 'tooltip',
    name: 'Tooltip appears',
    area: 'Menus and tooltips',
    when: 'The pointer rests on a control for 400ms.',
    source: '--transition-fast (styles.css); tooltip-in (components/Tooltip.css)',
    timing: TRANSITION_FAST,
    checked: 'documented',
    Demo: piece(
      'tooltip',
      'Tooltip appears',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'tip'),
          { opacity: { from: 0, to: 1 }, translateY: { from: -2, to: 0 } },
          TRANSITION_FAST,
        ),
      <div
        className="uim-piece uim-surface uim-menu-item"
        data-part="tip"
        style={{ left: 120, top: 60 }}
      >
        Split right
      </div>,
    ),
  },
  {
    id: 'toast',
    name: 'Toast comes in',
    area: 'Toasts',
    when: 'A notice is posted (a copy, an error): it fades in from 8px to the right. It leaves at once.',
    source: 'snackbar-in (components/Snackbar.css)',
    timing: TOAST_IN,
    checked: 'documented',
    Demo: piece(
      'toast',
      'Toast comes in',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'toast'),
          { opacity: { from: 0, to: 1 }, translateX: { from: 8, to: 0 } },
          TOAST_IN,
        ),
      <div
        className="uim-piece uim-surface uim-menu-item"
        data-part="toast"
        style={{ right: 12, bottom: 12 }}
      >
        Copied 3 lines
      </div>,
    ),
  },
  {
    id: 'cursor-glide',
    name: 'Cursor glides',
    area: 'Cursor',
    when: 'The cursor moves (typing, a jump, another pane): its corners chase the new cell, the trailing ones slower.',
    source: 'LEAD_TAU_MS, TRAIL_TAU_MS, SETTLE_PX (components/terminal/SmoothCursor.tsx)',
    timing: CURSOR_GLIDE,
    checked: 'documented',
    Demo: piece(
      'cursor-glide',
      'Cursor glides',
      (stage, tl) => move(tl, part(stage, 'cursor'), { left: { from: 24, to: 240 } }, CURSOR_GLIDE),
      <>
        <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ echo hello" />
        <div className="uim-piece uim-cursor" data-part="cursor" style={{ top: 34 }} />
      </>,
    ),
  },
  {
    id: 'cursor-blink',
    name: 'Cursor blinks',
    area: 'Cursor',
    when: 'A pane asks for a blinking cursor and `@tmuxy-cursor-blink` is on; each move restarts it.',
    source: 'smooth-cursor-blink (components/terminal/SmoothCursor.css)',
    timing: CURSOR_BLINK,
    checked: 'documented',
    Demo: piece(
      'cursor-blink',
      'Cursor blinks',
      (stage, tl) => {
        const cursor = part(stage, 'cursor');
        const half = { ...CURSOR_BLINK, duration: CURSOR_BLINK.duration / 2 };
        move(tl, cursor, { opacity: { from: 1, to: 0 } }, half);
        move(tl, cursor, { opacity: { from: 0, to: 1 } }, half, half.duration);
      },
      <>
        <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ " />
        <div className="uim-piece uim-cursor" data-part="cursor" style={{ left: 33, top: 34 }} />
      </>,
    ),
  },
  {
    id: 'spinner',
    name: 'Reconnect spinner',
    area: 'Overlays',
    when: 'The connection is lost and the app is reconnecting.',
    source: 'connection-spin (components/ConnectionOverlay.css)',
    timing: CONNECTION_SPIN,
    checked: 'documented',
    Demo: piece(
      'spinner',
      'Reconnect spinner',
      (stage, tl) =>
        move(tl, part(stage, 'spinner'), { rotate: { from: 0, to: 360 } }, CONNECTION_SPIN),
      <div className="uim-piece uim-spinner" data-part="spinner" style={{ left: 166, top: 61 }} />,
    ),
  },
  {
    id: 'sheet',
    name: 'Phone sheet settles',
    area: 'Phone',
    when: 'A finger lets go of the phone’s sheet: it settles open or shut.',
    source: '--phone-sheet-settle (styles/phone.css)',
    timing: PHONE_SHEET_SETTLE,
    checked: 'documented',
    Demo: piece(
      'sheet',
      'Phone sheet settles',
      (stage, tl) =>
        move(tl, part(stage, 'sheet'), { top: { from: 30, to: 100 } }, PHONE_SHEET_SETTLE),
      <MiniPane name="sheet" on box={at(8, 30, 344, 150)} />,
    ),
  },
  {
    id: 'phone-menu',
    name: 'Phone menu page',
    area: 'Phone',
    when: 'A phone menu opens a page (it comes from the right) or goes back (from the left).',
    source:
      '--transition-normal (styles.css); phone-menu-forward, phone-menu-back (components/phone/PhoneMenu.css)',
    timing: TRANSITION_NORMAL,
    checked: 'documented',
    Demo: piece(
      'phone-menu',
      'Phone menu page',
      (stage, tl) =>
        move(
          tl,
          part(stage, 'menu'),
          { opacity: { from: 0, to: 1 }, translateX: { from: 24, to: 0 } },
          TRANSITION_NORMAL,
        ),
      <Menu />,
    ),
  },
  {
    id: 'compose',
    name: 'Compose sheet returns',
    area: 'Phone',
    when: 'A finger lets go of the pulled compose sheet: it slides back into place.',
    source: '--transition-fast (styles.css); .compose-sheet (components/phone/ComposeSheet.css)',
    timing: TRANSITION_FAST,
    checked: 'documented',
    Demo: piece(
      'compose',
      'Compose sheet returns',
      (stage, tl) =>
        move(tl, part(stage, 'sheet'), { translateY: { from: 40, to: 0 } }, TRANSITION_FAST),
      <div
        className="uim-piece uim-surface uim-menu-item"
        data-part="sheet"
        style={at(8, 90, 344, 52)}
      >
        git commit -m
      </div>,
    ),
  },
  {
    id: 'copy-flash',
    name: 'Copy flash',
    area: 'Terminal',
    when: 'Text is copied: the copied text’s wash blinks twice.',
    source: 'copy-flash (styles/pane-layout.css); infra/dom/copyFlash.ts',
    timing: COPY_FLASH,
    checked: 'documented',
    Demo: piece(
      'copy-flash',
      'Copy flash',
      (stage, tl) => {
        const wash = part(stage, 'wash');
        const quarter = { ...COPY_FLASH, duration: COPY_FLASH.duration / 4 };
        [0, 1, 0, 1].forEach((from, i) =>
          move(tl, wash, { opacity: { from, to: 1 - from } }, quarter, i * quarter.duration),
        );
      },
      <>
        <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ cat notes.txt" />
        <div className="uim-piece uim-wash" data-part="wash" style={at(14, 32, 135, 18)} />
      </>,
    ),
  },
  {
    id: 'state-spinner',
    name: 'Working spinner',
    area: 'Terminal',
    when: 'A pane is marked working: a braille glyph in its header steps through ten frames.',
    source: 'SPINNER_STEP_MS (components/PaneStateMark.tsx)',
    timing: STATE_SPINNER,
    checked: 'documented',
    Demo: piece(
      'state-spinner',
      'Working spinner',
      (stage, tl) => {
        const glyph = part(stage, 'glyph');
        const step = { frame: 0 };
        tl.add(
          step,
          {
            frame: { from: 0, to: SPINNER_FRAMES.length },
            duration: STATE_SPINNER.duration,
            ease: (t: number) => t,
            onUpdate: () => {
              glyph.textContent = SPINNER_FRAMES[Math.floor(step.frame) % SPINNER_FRAMES.length];
            },
          },
          0,
        );
      },
      <div className="uim-piece uim-surface uim-menu-item" style={{ left: 130, top: 60 }}>
        <span data-part="glyph">{SPINNER_FRAMES[0]}</span> claude
      </div>,
    ),
  },
  {
    id: 'scroll-badge',
    name: 'Scroll badge fades',
    area: 'Terminal',
    when: 'A pane is scrolled: its position badge shows, then fades out 1.2s after the scrolling stops.',
    source:
      'components/terminal/TerminalPaneScroll.tsx; components/terminal/terminalPaneScrollHooks.ts',
    timing: SCROLL_BADGE_FADE,
    checked: 'documented',
    Demo: piece(
      'scroll-badge',
      'Scroll badge fades',
      (stage, tl) =>
        move(tl, part(stage, 'badge'), { opacity: { from: 0.6, to: 0 } }, SCROLL_BADGE_FADE),
      <>
        <MiniPane name="a" box={at(8, 8, 344, 134)} />
        <div
          className="uim-piece uim-surface uim-menu-item"
          data-part="badge"
          style={{ right: 20, top: 34 }}
        >
          120/480
        </div>
      </>,
    ),
  },
  {
    id: 'hover',
    name: 'Hover colours',
    area: 'Everywhere',
    when: 'The pointer goes over a tab, a close button, a menu item, a tree row, a status line link and the like.',
    source: '--transition-fast (styles.css), on every control that changes colour on hover',
    timing: TRANSITION_FAST,
    checked: 'documented',
    Demo: piece(
      'hover',
      'Hover colours',
      (stage, tl) =>
        move(tl, part(stage, 'wash'), { opacity: { from: 0, to: 1 } }, TRANSITION_FAST),
      <div className="uim-piece uim-surface" style={at(110, 50, 140, 50)}>
        <div className="uim-piece uim-hover" data-part="wash" style={{ inset: 0 }} />
        <div className="uim-piece uim-menu-item">Rename tab</div>
      </div>,
    ),
  },
];
