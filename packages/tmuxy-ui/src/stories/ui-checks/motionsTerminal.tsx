/**
 * The cursor, overlay, phone and terminal motions in the motion list
 * (`motionList.tsx`), each demo a cycle over the whole mock, desktop or
 * phone (`mockStages.tsx`), its piece where the app draws it: the motion,
 * then the way back. A motion that is periodic (a blink, a spinner) or ends
 * where it began (the copy flash) plays once and holds, as it always has.
 */

import { part } from './demoParts';
import { boxFor, cellOf, DESK, find, pane, put, tab } from './mockStages';
import { MENU_ROOT, PhoneMenuPage } from './PhoneMock';
import { CloseGlyph } from './mockGlyphs';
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

/** `el` (found on the stage) on `moves`, then back on the same transition. */
const andBack = (
  el: (s: HTMLElement) => HTMLElement,
  moves: (s: HTMLElement) => Moves,
  timing: Timing,
  [go, ret]: [string, string],
  motion: string,
): Step<HTMLElement>[] => [
  { label: go, timing, motion, play: (s, tl, t) => move(tl, el(s), moves(s), timing, t) },
  {
    label: ret,
    timing,
    note: SAME_WAY_BACK,
    play: (s, tl, t) => move(tl, el(s), back(moves(s)), timing, t),
  },
];

/** One step that comes back to where it began on its own. */
const once = (label: string, timing: Timing, motion: string, play: Step<HTMLElement>['play']) => [
  { label, timing, motion, play },
];

const cursor = (s: HTMLElement) => find(s, '.uim-term-cursor');

/** How each page of the phone menu demo comes in: the new page forward, the first one back. */
const PAGE_IN: Record<string, Moves> = { page: PHONE_MENU_FORWARD, menu: PHONE_MENU_BACK };

/** The Tab page of the phone menu (`menu.app`'s Tab submenu). */
const TAB_PAGE = [
  'New Tab',
  'Show All Tabs',
  'Next Tab',
  'Previous Tab',
  'Rename Tab',
  'Close Tab',
];

/** The desktop scene with the left pane marked working: its header leads with the state mark. */
const WORKING = {
  ...DESK,
  panes: DESK.panes.map((p, i) => (i === 0 ? { ...p, icon: SPINNER_FRAMES[0] } : p)),
};

/** The sheet raised to the top of the screen, the page and the strip fading under it. */
function raise(s: HTMLElement): Record<string, Moves> {
  const sheet = part(s, 'sheet');
  const fade = { opacity: { from: 1, to: 0 } };
  return { sheet: { marginTop: { from: 0, to: -sheet.offsetTop } }, top: fade, strip: fade };
}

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
      cursor,
      (s) => ({ translateX: { from: 0, to: 13 * cellOf(s).cw } }),
      CURSOR_GLIDE,
      ['jump', 'jump back'],
      'cursor-glide',
    ),
    { kind: 'desk' },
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
      const half = { ...CURSOR_BLINK, duration: CURSOR_BLINK.duration / 2 };
      move(tl, cursor(s), { opacity: { from: 1, to: 0 } }, half, t);
      move(tl, cursor(s), { opacity: { from: 0, to: 1 } }, half, t + half.duration);
    }),
    { kind: 'desk' },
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
    {
      kind: 'desk',
      body: (
        <div className="uim-piece uim-connection">
          <div className="uim-connection-scrim" />
          <div className="uim-connection-card">
            <span className="uim-spinner" data-part="spinner" />
            <span>Connecting…</span>
          </div>
        </div>
      ),
    },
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
    ['settle open', 'settle shut'].map((label, i) => ({
      label,
      timing: PHONE_SHEET_SETTLE,
      ...(i === 0 ? { motion: 'sheet' } : { note: SAME_WAY_BACK }),
      play: (s, tl, t) => {
        for (const [name, moves] of Object.entries(raise(s)))
          move(tl, part(s, name), i === 0 ? moves : back(moves), PHONE_SHEET_SETTLE, t);
      },
    })),
    { kind: 'phone' },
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
    {
      kind: 'phone',
      view: (
        <>
          <PhoneMenuPage title="Menu" rows={MENU_ROOT} name="menu" />
          <PhoneMenuPage
            title="Tab"
            back="Menu"
            rows={TAB_PAGE}
            name="page"
            style={{ opacity: 0 }}
          />
        </>
      ),
    },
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
        play: (s, tl, t) => tl.set(part(s, 'sheet-card'), { translateY: 40 }, t),
      },
      {
        label: 'return',
        timing: TRANSITION_FAST,
        motion: 'compose',
        play: (s, tl, t) =>
          move(tl, part(s, 'sheet-card'), { translateY: { from: 40, to: 0 } }, TRANSITION_FAST, t),
      },
    ],
    {
      kind: 'phone',
      over: (
        <div className="uim-piece uim-compose">
          <div className="uim-compose-sheet" data-part="sheet-card">
            <div className="uim-compose-bar">
              <div className="uim-compose-handle" />
              <div className="uim-compose-head">
                <span>Send to pane %2 - bash</span>
                <span className="uim-compose-x">×</span>
              </div>
            </div>
            <div className="uim-compose-text">git commit -m</div>
            <span className="uim-compose-send">Send</span>
          </div>
        </div>
      ),
    },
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
    {
      kind: 'desk',
      body: <div className="uim-piece uim-wash" data-part="wash" style={{ opacity: 0 }} />,
    },
    // Over the two lines copied, the right pane's second and third, as far as their text goes.
    (s) => {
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
    },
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
      const glyph = find(s, '[data-pane-id="%0"] .uim-icon-glyph');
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
    { kind: 'desk', scene: WORKING },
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
    { kind: 'desk', body: <div className="uim-piece uim-thumb" data-part="badge" /> },
    // 3px in from the right pane's right edge, under its header: 120 lines up a 480-line history.
    (s) => {
      const thumb = part(s, 'badge');
      const b = boxFor(thumb, pane(s, '%1'));
      const head = cellOf(s).ch;
      const room = b.height - head - 8;
      put(thumb, { left: b.left + b.width - 3 - 7, top: b.top + head + 4 + room * 0.249 });
    },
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
      (s) => part(s, 'hover'),
      () => ({ opacity: { from: 0, to: 1 } }),
      TRANSITION_FAST,
      ['pointer over', 'pointer away'],
      'hover',
    ),
    {
      kind: 'desk',
      over: (
        <span className="uim-piece uim-tab uim-tab-hover" data-part="hover" style={{ opacity: 0 }}>
          <span className="uim-tab-n">➊</span>
          <span className="uim-tab-name">alpha</span>
          <span className="uim-tab-x">
            <span>
              <CloseGlyph />
            </span>
          </span>
        </span>
      ),
    },
    // Over the first tab, its own box.
    (s) => {
      const hover = part(s, 'hover');
      const b = boxFor(hover, tab(s, 'alpha'));
      put(hover, { left: b.left, top: b.top, width: b.width, height: b.height });
    },
  ),
];
