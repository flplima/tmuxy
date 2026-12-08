/**
 * The cursor, overlay, phone and terminal motions in the motion list
 * (`motionList.tsx`), each demo a cycle over plain pieces: the motion, then
 * the way back. A motion that is periodic (a blink, a spinner) or ends where
 * it began (the copy flash) plays once and holds, as it always has.
 */

import { at, part } from './demoParts';
import { Menu, MiniPane } from './demoPieces';
import {
  AT_ONCE,
  CONNECTION_SPIN,
  COPY_FLASH,
  CURSOR_BLINK,
  CURSOR_GLIDE,
  PHONE_MENU_BACK,
  PHONE_MENU_FORWARD,
  PHONE_SHEET_SETTLE,
  SCROLL_BADGE_FADE,
  STATE_SPINNER,
  TRANSITION_FAST,
  TRANSITION_NORMAL,
  type Moves,
  type Timing,
} from './motionReference';
import { back, land, move, single, type DemoEntry, type Step } from './motionEntry';

const SPINNER_FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const SAME_WAY_BACK = 'the same transition, the other way';

/** A piece on `moves`, then back on the same transition. */
const andBack = (
  name: string,
  moves: Moves,
  timing: Timing,
  [go, ret]: [string, string],
  motion: string,
): Step<HTMLElement>[] => [
  { label: go, timing, motion, play: (s, tl, t) => move(tl, part(s, name), moves, timing, t) },
  {
    label: ret,
    timing,
    note: SAME_WAY_BACK,
    play: (s, tl, t) => move(tl, part(s, name), back(moves), timing, t),
  },
];

/** One step that comes back to where it began on its own. */
const once = (label: string, timing: Timing, motion: string, play: Step<HTMLElement>['play']) => [
  { label, timing, motion, play },
];

/** How each page of the phone menu demo comes in: the new page forward, the first one back. */
const PAGE_IN: Record<string, Moves> = { page: PHONE_MENU_FORWARD, menu: PHONE_MENU_BACK };

export const TERMINAL_DEMOS: DemoEntry[] = [
  single(
    {
      id: 'cursor-glide',
      name: 'Cursor glides',
      area: 'Cursor',
      when: 'The cursor moves (typing, a jump, another pane): its corners chase the new cell, the trailing ones slower.',
      source: 'LEAD_TAU_MS, TRAIL_TAU_MS, SETTLE_PX (components/terminal/SmoothCursor.tsx)',
      timing: CURSOR_GLIDE,
      checked: 'documented',
    },
    andBack(
      'cursor',
      { left: { from: 24, to: 240 } },
      CURSOR_GLIDE,
      ['jump', 'jump back'],
      'cursor-glide',
    ),
    <>
      <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ echo hello" />
      <div className="uim-piece uim-cursor" data-part="cursor" style={{ top: 34 }} />
    </>,
  ),
  single(
    {
      id: 'cursor-blink',
      name: 'Cursor blinks',
      area: 'Cursor',
      when: 'A pane asks for a blinking cursor and `@tmuxy-cursor-blink` is on; each move restarts it.',
      source: 'smooth-cursor-blink (components/terminal/SmoothCursor.css)',
      timing: CURSOR_BLINK,
      checked: 'documented',
    },
    once('blink', CURSOR_BLINK, 'cursor-blink', (s, tl, t) => {
      const cursor = part(s, 'cursor');
      const half = { ...CURSOR_BLINK, duration: CURSOR_BLINK.duration / 2 };
      move(tl, cursor, { opacity: { from: 1, to: 0 } }, half, t);
      move(tl, cursor, { opacity: { from: 0, to: 1 } }, half, t + half.duration);
    }),
    <>
      <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ " />
      <div className="uim-piece uim-cursor" data-part="cursor" style={{ left: 33, top: 34 }} />
    </>,
  ),
  single(
    {
      id: 'spinner',
      name: 'Reconnect spinner',
      area: 'Overlays',
      when: 'The connection is lost and the app is reconnecting.',
      source: 'connection-spin (components/ConnectionOverlay.css)',
      timing: CONNECTION_SPIN,
      checked: 'documented',
    },
    once('turn', CONNECTION_SPIN, 'spinner', (s, tl, t) =>
      move(tl, part(s, 'spinner'), { rotate: { from: 0, to: 360 } }, CONNECTION_SPIN, t),
    ),
    <div className="uim-piece uim-spinner" data-part="spinner" style={{ left: 166, top: 61 }} />,
  ),
  single(
    {
      id: 'sheet',
      name: 'Phone sheet settles',
      area: 'Phone',
      when: 'A finger lets go of the phone’s sheet: it settles open or shut.',
      source: '--phone-sheet-settle (styles/phone.css)',
      timing: PHONE_SHEET_SETTLE,
      checked: 'documented',
    },
    andBack(
      'sheet',
      { top: { from: 30, to: 100 } },
      PHONE_SHEET_SETTLE,
      ['settle down', 'settle up'],
      'sheet',
    ),
    <MiniPane name="sheet" on box={at(8, 30, 344, 150)} />,
  ),
  single(
    {
      id: 'phone-menu',
      name: 'Phone menu page',
      area: 'Phone',
      when: 'A phone menu opens a page (it comes from the right) or goes back (from the left).',
      source:
        '--transition-normal (styles.css); phone-menu-forward, phone-menu-back (components/phone/PhoneMenu.css)',
      timing: TRANSITION_NORMAL,
      checked: 'documented',
    },
    [
      ['forward', 'menu', 'page'],
      ['back', 'page', 'menu'],
    ].map(([label, leaving, coming], i) => ({
      label,
      timing: TRANSITION_NORMAL,
      ...(i === 0 ? { motion: 'phone-menu' } : { note: 'phone-menu-back, on --transition-normal' }),
      play: (s, tl, t) => {
        // The page left is replaced at once, put where its own way in starts; the one shown comes in.
        land(tl, part(s, leaving), PAGE_IN[leaving], t);
        move(tl, part(s, coming), PAGE_IN[coming], TRANSITION_NORMAL, t);
      },
    })),
    <>
      <Menu />
      <Menu
        name="page"
        items={['Rename', 'Move left', 'Move right', 'Close']}
        style={{ opacity: 0 }}
      />
    </>,
  ),
  single(
    {
      id: 'compose',
      name: 'Compose sheet returns',
      area: 'Phone',
      when: 'A finger lets go of the pulled compose sheet: it slides back into place.',
      source: '--transition-fast (styles.css); .compose-sheet (components/phone/ComposeSheet.css)',
      timing: TRANSITION_FAST,
      checked: 'documented',
    },
    [
      {
        label: 'pull',
        timing: AT_ONCE,
        note: 'it follows the finger, at no pace of the app’s: drawn at once',
        play: (s, tl, t) => tl.set(part(s, 'sheet'), { translateY: 40 }, t),
      },
      {
        label: 'return',
        timing: TRANSITION_FAST,
        motion: 'compose',
        play: (s, tl, t) =>
          move(tl, part(s, 'sheet'), { translateY: { from: 40, to: 0 } }, TRANSITION_FAST, t),
      },
    ],
    <div
      className="uim-piece uim-surface uim-menu-item"
      data-part="sheet"
      style={at(8, 90, 344, 52)}
    >
      git commit -m
    </div>,
  ),
  single(
    {
      id: 'copy-flash',
      name: 'Copy flash',
      area: 'Terminal',
      when: 'Text is copied: the copied text’s wash blinks twice.',
      source: 'copy-flash (styles/pane-layout.css); infra/dom/copyFlash.ts',
      timing: COPY_FLASH,
      checked: 'documented',
    },
    once('flash', COPY_FLASH, 'copy-flash', (s, tl, t) => {
      const quarter = { ...COPY_FLASH, duration: COPY_FLASH.duration / 4 };
      [0, 1, 0, 1].forEach((from, i) =>
        move(
          tl,
          part(s, 'wash'),
          { opacity: { from, to: 1 - from } },
          quarter,
          t + i * quarter.duration,
        ),
      );
    }),
    <>
      <MiniPane name="a" on box={at(8, 8, 344, 134)} text="$ cat notes.txt" />
      <div className="uim-piece uim-wash" data-part="wash" style={at(14, 32, 135, 18)} />
    </>,
  ),
  single(
    {
      id: 'state-spinner',
      name: 'Working spinner',
      area: 'Terminal',
      when: 'A pane is marked working: a braille glyph in its header steps through ten frames.',
      source: 'SPINNER_STEP_MS (components/PaneStateMark.tsx)',
      timing: STATE_SPINNER,
      checked: 'documented',
    },
    once('ten frames', STATE_SPINNER, 'state-spinner', (s, tl, t) => {
      const glyph = part(s, 'glyph');
      const step = { frame: 0 };
      tl.add(
        step,
        {
          frame: { from: 0, to: SPINNER_FRAMES.length },
          duration: STATE_SPINNER.duration,
          ease: (x: number) => x,
          onUpdate: () => {
            glyph.textContent = SPINNER_FRAMES[Math.floor(step.frame) % SPINNER_FRAMES.length];
          },
        },
        t,
      );
    }),
    <div className="uim-piece uim-surface uim-menu-item" style={{ left: 130, top: 60 }}>
      <span data-part="glyph">{SPINNER_FRAMES[0]}</span> claude
    </div>,
  ),
  single(
    {
      id: 'scroll-badge',
      name: 'Scroll badge fades',
      area: 'Terminal',
      when: 'A pane is scrolled: its position badge shows, then fades out 1.2s after the scrolling stops.',
      source:
        'components/terminal/TerminalPaneScroll.tsx; components/terminal/terminalPaneScrollHooks.ts',
      timing: SCROLL_BADGE_FADE,
      checked: 'documented',
    },
    // Showing and fading are one inline transition, 300ms ease-out either way; the fade is the motion listed.
    [
      { label: 'show', note: 'the same transition, the other way', moves: { from: 0, to: 0.6 } },
      { label: 'fade', motion: 'scroll-badge', moves: { from: 0.6, to: 0 } },
    ].map(({ moves, ...step }) => ({
      ...step,
      timing: SCROLL_BADGE_FADE,
      play: (s, tl, t) => move(tl, part(s, 'badge'), { opacity: moves }, SCROLL_BADGE_FADE, t),
    })),
    <>
      <MiniPane name="a" box={at(8, 8, 344, 134)} />
      <div
        className="uim-piece uim-surface uim-menu-item"
        data-part="badge"
        style={{ right: 20, top: 34, opacity: 0 }}
      >
        120/480
      </div>
    </>,
  ),
  single(
    {
      id: 'hover',
      name: 'Hover colours',
      area: 'Everywhere',
      when: 'The pointer goes over a tab, a close button, a menu item, a tree row, a status line link and the like.',
      source: '--transition-fast (styles.css), on every control that changes colour on hover',
      timing: TRANSITION_FAST,
      checked: 'documented',
    },
    andBack(
      'wash',
      { opacity: { from: 0, to: 1 } },
      TRANSITION_FAST,
      ['pointer over', 'pointer away'],
      'hover',
    ),
    <div className="uim-piece uim-surface" style={at(110, 50, 140, 50)}>
      <div className="uim-piece uim-hover" data-part="wash" style={{ inset: 0 }} />
      <div className="uim-piece uim-menu-item">Rename tab</div>
    </div>,
  ),
];
