/**
 * How the UI should move, written down: one anime.js timeline per motion,
 * over the mock's elements, from the box each starts at to the box it ends
 * at. The durations and easings are the app's stated ones, copied here on
 * purpose rather than read from the page: a token that drifts from what the
 * design asked for is what these checks exist to catch.
 */

import { createTimeline, cubicBezier, type Timeline } from 'animejs';
import type { Frame } from './motionCompare';

type Ease = (t: number) => number;

export interface Timing {
  duration: number;
  ease: Ease;
  /** The easing as the CSS spells it, for a person reading the catalogue. */
  easing: string;
}

/** An easing and its CSS spelling, kept together. */
const curve = (easing: string, ease: Ease) => ({ ease, easing });

/** The design's one curve for panes: quick off the mark, a long soft landing. */
const PANE_CURVE = curve('cubic-bezier(0.2, 0.8, 0.2, 1)', cubicBezier(0.2, 0.8, 0.2, 1));

/**
 * `--transition-pane-enter` (styles.css, PaneLayoutMorph.ts): a split's new
 * pane growing out of the one it split from, and every pane that makes room
 * for it or takes a closed pane's room, on the one clock.
 */
export const PANE_ENTER: Timing = { duration: 180, ...PANE_CURVE };

/** `--transition-pane-size`: a resize, a stack opening the row the focus moved to. */
export const PANE_SIZE: Timing = { duration: 150, ...PANE_CURVE };

/** `--transition-pane-zoom`: a pane zooming to fill the grid, and back. */
export const PANE_ZOOM: Timing = { duration: 160, ...PANE_CURVE };

/** CSS's own `ease`, `ease-out`, `linear` and `step-end` (`steps(1, end)`), as anime.js eases. */
const CSS_EASE = curve('ease', cubicBezier(0.25, 0.1, 0.25, 1));
const CSS_EASE_OUT = curve('ease-out', cubicBezier(0, 0, 0.58, 1));
const LINEAR = curve('linear', (t) => t);
const STEP_END = curve('step-end', (t) => (t < 1 ? 0 : 1));

/** `float-appear` (FloatPane.css): CSS `ease-out`, a float unfolding from 85% of its height. */
export const FLOAT_APPEAR: Timing = { duration: 200, ...CSS_EASE_OUT };

/*
 * The motions the UI checks do not hold the app to yet, written down for the
 * motion catalogue (`motionCatalogue.tsx`) from the rule each comes from. A
 * check that comes later takes its timing from here.
 */

/** `--transition-fast` (styles.css): hover colours, the tooltip, the compose sheet. */
export const TRANSITION_FAST: Timing = { duration: 100, ...CSS_EASE };

/** `--transition-normal` (styles.css): menus, the tab preview, the tree folding, phone menu pages. */
export const TRANSITION_NORMAL: Timing = { duration: 150, ...CSS_EASE };

/** `--transition-layout` (styles.css): a divider moving, the focus ring's shadow. */
export const TRANSITION_LAYOUT: Timing = { duration: 100, ...LINEAR };

/** `--transition-active` (styles.css): the focus cue, a pane's surface and text dimming. */
export const TRANSITION_ACTIVE: Timing = { duration: 80, ...CSS_EASE_OUT };

/** `slide-in-*` (FloatPane.css): a drawer sliding in from its edge. */
export const DRAWER_SLIDE: Timing = { duration: 200, ...CSS_EASE_OUT };

/** `.pane-drag-ghost` (pane-layout.css): the drop ghost following a dragged pane's target. */
export const DRAG_GHOST: Timing = { duration: 60, ...CSS_EASE_OUT };

/** `.tab-name.is-making-way` (WindowTabs.css): tabs stepping aside for a dragged one. */
export const TAB_MAKE_WAY: Timing = { duration: 120, ...CSS_EASE_OUT };

/** `--tab-overview-motion` (tab-overview.css): the grid shrinking into its card, and back. */
export const TAB_OVERVIEW: Timing = { duration: 200, ...CSS_EASE };

/**
 * A swipe's settle (gestures.ts `SWIPE_EASING`, `swipeSettleMs`): 90 to
 * 320ms by the finger's speed; written down at its longest.
 */
export const SWIPE_SETTLE: Timing = {
  duration: 320,
  ...curve('cubic-bezier(0.25, 0.9, 0.3, 1)', cubicBezier(0.25, 0.9, 0.3, 1)),
};

/** `sidebar-peek-*` (sidebars.css): a closed sidebar peeking in, and its backdrop. */
export const SIDEBAR_PEEK: Timing = { duration: 120, ...CSS_EASE_OUT };

/** `snackbar-in` (Snackbar.css): a toast coming in. */
export const TOAST_IN: Timing = { duration: 150, ...CSS_EASE_OUT };

/** `--phone-sheet-settle` (phone.css): the phone's sheet settling open or shut. */
export const PHONE_SHEET_SETTLE: Timing = { duration: 280, ...PANE_CURVE };

/**
 * The smooth cursor (SmoothCursor.tsx): each trailing corner closes on its
 * target by e^(-t/32ms) (`TRAIL_TAU_MS`) until within `SETTLE_PX`; a jump of
 * 100px settles in about 160ms.
 */
const TRAIL_TAU_MS = 32;
const CURSOR_SETTLE_MS = 160;
export const CURSOR_GLIDE: Timing = {
  duration: CURSOR_SETTLE_MS,
  ...curve(
    'exponential chase, τ 32ms',
    (t) =>
      (1 - Math.exp((-t * CURSOR_SETTLE_MS) / TRAIL_TAU_MS)) /
      (1 - Math.exp(-CURSOR_SETTLE_MS / TRAIL_TAU_MS)),
  ),
};

/** `smooth-cursor-blink` (SmoothCursor.css): on half, off half, 1.06s. */
export const CURSOR_BLINK: Timing = { duration: 1060, ...STEP_END };

/** `copy-flash` (pane-layout.css): the copied text's wash blinks twice in 450ms. */
export const COPY_FLASH: Timing = { duration: 450, ...curve('steps(1, end)', STEP_END.ease) };

/** `connection-spin` (ConnectionOverlay.css): one turn of the reconnect spinner. */
export const CONNECTION_SPIN: Timing = { duration: 900, ...LINEAR };

/** PaneStateMark.tsx: a working pane's spinner, ten glyphs `SPINNER_STEP_MS` (80ms) apart. */
export const STATE_SPINNER: Timing = {
  duration: 800,
  ...curve('ten steps, 80ms apart', STEP_END.ease),
};

/** TerminalPaneScroll.tsx: the scroll position badge fading out. */
export const SCROLL_BADGE_FADE: Timing = { duration: 300, ...CSS_EASE_OUT };

/**
 * A change the app makes with no motion of its own, drawn landing at once:
 * a float, a drawer, a tooltip, a toast or a peek going (each is unmounted,
 * with no leaving animation in its CSS), a closed pane (gone at once; the
 * panes left glide into its room), and whatever a finger drags (it follows
 * the finger, at no pace of the app's). Every other way back is a CSS
 * transition running the other way on the same token, so a demo's return
 * takes the forward constant itself: a resize back, a divider, the focus cue,
 * the drop ghost, tabs making way, the tab preview, the Tab Overview growing
 * back, a swipe, the tree unfolding, the phone sheet, the compose sheet, the
 * cursor, the scroll badge showing and the hover colours.
 */
export const AT_ONCE: Timing = { duration: 0, ...curve('at once', () => 1) };

/**
 * A drag that the layout follows (a pane divider, a sidebar's edge): nothing
 * of the app's eases it; the boxes take each whole cell the pointer reaches,
 * at once. The duration is the demo's hand, not a token of the app's.
 */
export const DRAG_FOLLOW: Timing = {
  duration: 600,
  ...curve('a cell at a time, under the pointer', (t) => t),
};

/**
 * How long the app waits on a resting pointer before it reacts, in ms: a
 * demo's pointer rests that long before the motion starts. TOOLTIP_DELAY_MS
 * (components/Tooltip.tsx), TAB_PREVIEW_DELAY_MS (components/TabPreview.tsx),
 * PEEK_OPEN_DELAY_MS and PEEK_CLOSE_DELAY_MS (components/useSidebarPeek.ts)
 * and SWAP_DWELL_MS (machines/drag/dragMachine.ts).
 */
export const POINTER_WAITS = {
  tooltip: 400,
  tabPreview: 500,
  peek: 150,
  peekClose: 300,
  swapDwell: 250,
} as const;

/**
 * What a motion moves, from and to, where that is the app's own and not the
 * page's: a demo plays it over its piece, a stepped check (`stepCheck.ts`)
 * holds the app's element to it. Numbers are px, or plain for opacity and scale.
 */
export type Moves = Record<string, { from: number | string; to: number | string }>;

/** `floating-surface-in`: a menu or the tab preview arriving. */
export const MENU_IN: Moves = { opacity: { from: 0, to: 1 }, translateY: { from: -6, to: 0 } };

/** `floating-surface-out`: a menu or the tab preview leaving. */
export const MENU_OUT: Moves = { opacity: { from: 1, to: 0 }, translateY: { from: 0, to: -6 } };

/** `tooltip-in`. */
export const TOOLTIP_MOVES: Moves = {
  opacity: { from: 0, to: 1 },
  translateY: { from: -2, to: 0 },
};

/** `snackbar-in`. */
export const TOAST_MOVES: Moves = { opacity: { from: 0, to: 1 }, translateX: { from: 8, to: 0 } };

/** `slide-in-left`: a left drawer, from its own width off the edge. */
export const DRAWER_LEFT_MOVES: Moves = { translateX: { from: '-100%', to: 0 } };

/** `phone-menu-forward` and `phone-menu-back` (PhoneMenu.css): a page coming in, and going back. */
export const PHONE_MENU_FORWARD: Moves = {
  opacity: { from: 0, to: 1 },
  translateX: { from: 24, to: 0 },
};
export const PHONE_MENU_BACK: Moves = {
  opacity: { from: 0, to: 1 },
  translateX: { from: -24, to: 0 },
};

/** `sidebar-peek-slide-left`, and `sidebar-peek-fade` for its backdrop. */
export const PEEK_MOVES: Moves = { translateX: { from: -24, to: 0 }, opacity: { from: 0, to: 1 } };
export const PEEK_BACKDROP: Moves = { opacity: { from: 0, to: 1 } };

/** `--active-text-opacity` and `--inactive-text-opacity` (styles.css): the focus cue's text. */
export const FOCUS_IN: Moves = { opacity: { from: 0.7, to: 1 } };
export const FOCUS_OUT: Moves = { opacity: { from: 1, to: 0.7 } };

const px = (v: number) => `${v}px`;

/**
 * One element gliding from `from` to `to`. Boxes are in the coordinates of
 * the element's positioned parent, as the mock places them.
 */
export function glide(
  tl: Timeline,
  el: HTMLElement,
  from: Frame,
  to: Frame,
  timing: Timing,
  at = 0,
) {
  tl.add(
    el,
    {
      left: { from: px(from.left), to: px(to.left) },
      top: { from: px(from.top), to: px(to.top) },
      width: { from: px(from.width), to: px(to.width) },
      height: { from: px(from.height), to: px(to.height) },
      opacity: { from: from.opacity, to: to.opacity },
      duration: timing.duration,
      ease: timing.ease,
    },
    at,
  );
}

/** `--zoom-collapse-scale` (styles.css). */
const ZOOM_COLLAPSE_SCALE = 0.4;

/**
 * The panes a zoom hides fold into the grid's centre: each moves its own
 * centre there, shrinks to `--zoom-collapse-scale` and fades
 * (`collapseTransform`, components/AnimatedPaneWrapper.tsx;
 * `.pane-zoom-collapsing`). Undoing the zoom runs it back out
 * (`.pane-zoom-expanding`). `box` is the pane's box, `centre` the grid's,
 * both in the pane's positioned parent.
 */
export function zoomFold(
  tl: Timeline,
  el: HTMLElement,
  box: Frame,
  centre: { x: number; y: number },
  timing: Timing,
  way: 'in' | 'out',
  at = 0,
) {
  const folded = {
    translateX: centre.x - (box.left + box.width / 2),
    translateY: centre.y - (box.top + box.height / 2),
    scale: ZOOM_COLLAPSE_SCALE,
    opacity: 0,
  };
  const open = { translateX: 0, translateY: 0, scale: 1, opacity: 1 };
  const [from, to] = way === 'in' ? [open, folded] : [folded, open];
  const props = Object.fromEntries(
    Object.keys(open).map((k) => [
      k,
      { from: from[k as keyof typeof open], to: to[k as keyof typeof open] },
    ]),
  );
  tl.add(el, { ...props, duration: timing.duration, ease: timing.ease }, at);
}

/** The centre of a box: where a zoom folds the other panes to. */
export const centreOf = (box: Frame) => ({
  x: box.left + box.width / 2,
  y: box.top + box.height / 2,
});

/** The float's unfolding: its opacity and vertical scale, about its centre. */
export function unfold(tl: Timeline, el: HTMLElement, timing: Timing, at = 0) {
  tl.add(
    el,
    {
      opacity: { from: 0, to: 1 },
      scaleY: { from: 0.85, to: 1 },
      duration: timing.duration,
      ease: timing.ease,
    },
    at,
  );
}

/** Where `unfold` starts: a float, before it appears and once it has closed. */
export const FLOAT_HIDDEN = { opacity: 0, scaleY: 0.85 };

/** A timeline the check drives: it plays once for the eye, then is seeked. */
export const referenceTimeline = (): Timeline => createTimeline({ autoplay: false });
