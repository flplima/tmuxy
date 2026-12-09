/**
 * The cursor, overlay, phone and terminal motions in the motion list
 * (`motionList.tsx`), each demo a cycle over the whole mock, desktop or
 * phone (`mockStages.tsx`), its piece where the app draws it: the motion,
 * then the way back. A motion that is periodic (a blink, a spinner) or ends
 * where it began (the copy flash) plays once and holds, as it always has.
 * The copy flash plays its proposal, one flash (`proposalSteps.ts`): the
 * mock is ahead of the app there.
 */

import { part } from './demoParts';
import { boxFor, cellOf, DESK, find, pane, placeWash, put, tab, WASH_STAGE } from './mockStages';
import { COPY_PROPOSED } from './proposalSteps';
import { COPY_FLASH_ONCE } from './motionProposals';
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
import {
  by,
  click,
  CLICK_MS,
  glide,
  handPace,
  press,
  putPointer,
  REACH_MS,
  spot,
  type Pt,
} from './pointer';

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

/** The phone menu's Tab row, and the Tab page's way back, where a finger taps. */
const menuSpots = (s: HTMLElement): [Pt, Pt] => [
  spot(s, [...part(s, 'menu').querySelectorAll('.uim-phone-menu-row')][1]),
  spot(s, find(s, '.uim-phone-menu-back')),
];

/** The compose sheet's bar, where a finger takes it. */
const composeSpot = (s: HTMLElement) => spot(s, find(s, '.uim-compose-bar'), 0.4, 0.5);

/** Where the pointer rests over the panes, and the first tab it goes over. */
function hoverSpots(s: HTMLElement): [Pt, Pt] {
  const onTab = spot(s, tab(s, 'alpha'));
  return [by(onTab, 20, 100), onTab];
}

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

/** How far a finger pulls the phone's sheet before it lets go, in px. */
const PULL_PX = 70;

/**
 * The sheet let go `PULL_PX` up from where it rests, settling the rest of the
 * way to the top of the screen, the page and the strip fading under it.
 */
function raise(s: HTMLElement): Record<string, Moves> {
  const sheet = part(s, 'sheet');
  const fade = { opacity: { from: 1, to: 0 } };
  return { sheet: { marginTop: { from: -PULL_PX, to: -sheet.offsetTop } }, top: fade, strip: fade };
}

/** The sheet's handle, resting and raised, where a finger takes it. */
function handleSpots(s: HTMLElement): [Pt, Pt] {
  const rest = spot(s, find(s, '.uim-phone-handle'));
  return [rest, by(rest, 0, -part(s, 'sheet').offsetTop)];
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
      when: 'The connection is lost and the app is reconnecting. The mock covers the whole app with it, the tab strip and the status line too: a proposed look, the app covers the pane area only.',
      source: 'connection-spin (components/ConnectionOverlay.css)',
      timing: CONNECTION_SPIN,
      checked: 'documented',
    },
    once('turn', CONNECTION_SPIN, 'spinner', (s, tl, t) =>
      move(tl, part(s, 'spinner'), { rotate: { from: 0, to: 360 } }, CONNECTION_SPIN, t),
    ),
    {
      kind: 'desk',
      over: (
        <div className="uim-piece uim-connection uim-connection-all">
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
      // The finger pulls the handle, the sheet under it, then lets go.
      lead: REACH_MS,
      hand: (s, tl, t, at) => {
        const [rest, raised] = handleSpots(s);
        const from = i === 0 ? rest : raised;
        const pull = i === 0 ? -PULL_PX : PULL_PX;
        const top = -part(s, 'sheet').offsetTop;
        press(tl, s, true, t);
        glide(tl, s, from, by(from, 0, pull), REACH_MS, t);
        const sheet = i === 0 ? { from: 0, to: -PULL_PX } : { from: top, to: top + PULL_PX };
        move(tl, part(s, 'sheet'), { marginTop: sheet }, handPace(REACH_MS), t);
        press(tl, s, false, at);
        // Lifted, the finger goes back to where the next pull starts.
        glide(tl, s, by(from, 0, pull), i === 0 ? raised : rest, PHONE_SHEET_SETTLE.duration, at);
      },
      play: (s, tl, t) => {
        const moves = raise(s);
        if (i === 1) {
          const top = -part(s, 'sheet').offsetTop;
          moves.sheet = { marginTop: { from: top + PULL_PX, to: 0 } };
        }
        for (const [name, m] of Object.entries(moves))
          move(tl, part(s, name), i === 0 || name === 'sheet' ? m : back(m), PHONE_SHEET_SETTLE, t);
      },
    })),
    { kind: 'phone', pointer: 'touch' },
    (s) => putPointer(s, handleSpots(s)[0]),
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
      // A tap on the Tab row; a tap on the way back, and the finger off where it began.
      lead: i === 0 ? CLICK_MS : REACH_MS + CLICK_MS,
      hand: (s, tl, t, at) => {
        const [row, backButton] = menuSpots(s);
        if (i === 1) glide(tl, s, row, backButton, REACH_MS, t);
        click(tl, s, at - CLICK_MS);
        if (i === 1) glide(tl, s, backButton, row, TRANSITION_NORMAL.duration, at);
      },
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
      pointer: 'touch',
    },
    (s) => putPointer(s, menuSpots(s)[0]),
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
        lead: REACH_MS,
        hand: (s, tl, t) => {
          const bar = composeSpot(s);
          press(tl, s, true, t);
          glide(tl, s, bar, by(bar, 0, 40), REACH_MS, t);
          move(
            tl,
            part(s, 'sheet-card'),
            { translateY: { from: 0, to: 40 } },
            handPace(REACH_MS),
            t,
          );
        },
        play: (s, tl, t) => tl.set(part(s, 'sheet-card'), { translateY: 40 }, t),
      },
      {
        label: 'return',
        timing: TRANSITION_FAST,
        motion: 'compose',
        // Let go; the lifted finger is back where it took the bar.
        hand: (s, tl, t) => {
          const bar = composeSpot(s);
          press(tl, s, false, t);
          glide(tl, s, by(bar, 0, 40), bar, TRANSITION_FAST.duration, t);
        },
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
      pointer: 'touch',
    },
    (s) => putPointer(s, composeSpot(s)),
  ),
  single(
    {
      id: 'copy-flash',
      name: 'Copy flash',
      area: 'Terminal',
      when: 'Text is copied: the copied text’s wash flashes once.',
      source: 'copy-flash (styles/pane-layout.css); infra/dom/copyFlash.ts',
      timing: COPY_FLASH_ONCE,
      checked: 'documented',
      ahead: { proposal: 'proposal-copy-flash', today: 'two blinks', app: COPY_FLASH },
    },
    COPY_PROPOSED.map((step) => ({ ...step, motion: 'copy-flash' })),
    WASH_STAGE,
    placeWash,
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
    ).map((step, i) => ({
      ...step,
      lead: REACH_MS,
      hand: (s, tl, t) => {
        const [rest, onTab] = hoverSpots(s);
        glide(tl, s, i === 0 ? rest : onTab, i === 0 ? onTab : rest, REACH_MS, t);
      },
    })),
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
      pointer: 'arrow',
    },
    // Over the first tab, its own box.
    (s) => {
      const hover = part(s, 'hover');
      const b = boxFor(hover, tab(s, 'alpha'));
      put(hover, { left: b.left, top: b.top, width: b.width, height: b.height });
      putPointer(s, hoverSpots(s)[0]);
    },
  ),
];
