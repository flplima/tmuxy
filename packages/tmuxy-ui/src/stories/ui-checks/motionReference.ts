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
 * pane opening out of the split side's edge, and every pane that makes room
 * for it, on the one clock.
 */
export const PANE_ENTER: Timing = { duration: 180, ...PANE_CURVE };

/**
 * `--transition-pane-leave` (styles.css, components/paneLeave.ts): a closed
 * pane's still copy folding to its outer edge, and the panes left growing
 * into its room, on the one clock; shorter than the split.
 */
export const PANE_LEAVE: Timing = { duration: 150, ...PANE_CURVE };

/** CSS's `ease-out`, as an anime.js ease. */
const CSS_EASE_OUT = curve('ease-out', cubicBezier(0, 0, 0.58, 1));

/** `--transition-pane-fade-in` (styles.css): a split's new pane fading in, over the first half of its growth. */
export const PANE_FADE_IN: Timing = { duration: 90, ...CSS_EASE_OUT };

/** `--transition-pane-size`: a resize, a stack opening the row the focus moved to, two panes swapped, a dropped pane landing. */
export const PANE_SIZE: Timing = { duration: 150, ...PANE_CURVE };

/**
 * `--transition-pane-size` on a stack's cards (styles/pane-look.css): a row
 * moved among the cards slides to its new place, the cards between slide one
 * place to make room, each taking its new step back on the same clock.
 */
export const STACK_SLIDE: Timing = { duration: 150, ...PANE_CURVE };

/**
 * `--transition-pane-refold`: the focus moving in a stack, every row sliding
 * to its new place (components/paneRefold.ts).
 */
export const PANE_REFOLD: Timing = {
  duration: 260,
  ...curve('cubic-bezier(0.4, 0, 0.2, 1)', cubicBezier(0.4, 0, 0.2, 1)),
};

/** `--transition-pane-refold-fade`: the row that opens gaining its strength as it slides out of its card. */
export const PANE_REFOLD_FADE: Timing = { duration: 160, ...CSS_EASE_OUT };

/**
 * `--transition-pane-refold-appear`: the card of the row that slid off the
 * edge, fading in after `PANE_REFOLD_APPEAR_DELAY`.
 */
export const PANE_REFOLD_APPEAR: Timing = { duration: 140, ...CSS_EASE_OUT };
export const PANE_REFOLD_APPEAR_DELAY = 120;

/** `--transition-pane-zoom`: a pane zooming to fill the grid, and back. */
export const PANE_ZOOM: Timing = { duration: 160, ...PANE_CURVE };

/** CSS's own `ease`, `linear` and `step-end` (`steps(1, end)`), as anime.js eases. */
const CSS_EASE = curve('ease', cubicBezier(0.25, 0.1, 0.25, 1));
const LINEAR = curve('linear', (t) => t);
const STEP_END = curve('step-end', (t) => (t < 1 ? 0 : 1));

/**
 * `--transition-pane-zoom-fade`: the panes a zoom covers fading where they
 * are, quicker than the zoom, so they are gone before it covers them; and
 * coming back on zoom out.
 */
export const PANE_ZOOM_FADE: Timing = { duration: 100, ...CSS_EASE_OUT };

/** `--zoom-others-in-delay`: how long into a zoom out the covered panes begin to come back. */
export const ZOOM_OTHERS_IN_DELAY = 60;

/**
 * `--transition-pane-leave-fade`: the closed pane's copy fading out, gone
 * before it is a sliver. Under reduced motion it is the only motion of a
 * close: 80ms, where the copy is.
 */
export const PANE_LEAVE_FADE: Timing = { duration: 100, ...CSS_EASE_OUT };

/** `--zoom-collapse-scale`: how far the covered panes settle about their own centre as they fade. */
export const ZOOM_COLLAPSE_SCALE = 0.96;

/** Gathering speed as it goes, for something leaving: `cubic-bezier(0.4, 0, 1, 1)`. */
const ACCELERATE = curve('cubic-bezier(0.4, 0, 1, 1)', cubicBezier(0.4, 0, 1, 1));

/** `float-appear` (FloatPane.css): a float opening, a fade and an even scale on the pane curve. */
export const FLOAT_APPEAR: Timing = { duration: 160, ...PANE_CURVE };

/** `float-leave` (FloatPane.css): a float closing, shorter than it opened, speeding up. */
export const FLOAT_LEAVE: Timing = { duration: 120, ...ACCELERATE };

/** Where a float opens from and closes to: a whole scale, so its text keeps its shape. */
export const FLOAT_SCALE = 0.96;

/** `float-minimize` (FloatPane.css): a float shrinking onto its pill and fading, speeding up. */
export const FLOAT_MINIMIZE: Timing = { duration: 140, ...ACCELERATE };

/** `pill-cue` (FloatQueue.css): once the float has landed, the pill's accent ring fading out. */
export const PILL_CUE: Timing = { duration: 100, ...CSS_EASE_OUT };

/** A minimize as its demo's step plays it: the float's shrink, then the pill's cue. */
export const FLOAT_PARK: Timing = {
  duration: FLOAT_MINIMIZE.duration + PILL_CUE.duration,
  easing: `${ACCELERATE.easing} for the ${FLOAT_MINIMIZE.duration}ms shrink, then the pill's ${PILL_CUE.duration}ms cue`,
  ease: (t) =>
    ACCELERATE.ease(
      Math.min(1, (t * (FLOAT_MINIMIZE.duration + PILL_CUE.duration)) / FLOAT_MINIMIZE.duration),
    ),
};

/** `float-restore` (FloatPane.css): a float growing back out of its pill, on the pane curve. */
export const FLOAT_RESTORE: Timing = { duration: 180, ...PANE_CURVE };

/** `float-restore-fade`: the restored float's fade in, over the first half of its way back. */
export const FLOAT_RESTORE_FADE: Timing = { duration: 90, ...CSS_EASE_OUT };

/** `float-fade-in`, `float-fade-out`: under reduced motion a float fades in place, either way. */
export const FLOAT_FADE: Timing = { duration: 80, ...CSS_EASE_OUT };

/*
 * Pane groups (components/paneGroupMotion.ts, the tokens in styles.css). A
 * Shift drag joins a pane to a group, or takes a member out of one; a click
 * on a member's tab switches the one shown.
 */

/** `--transition-group-switch`: the member a switch brings into view fading in where it is. */
export const GROUP_SWITCH: Timing = { duration: 120, ...CSS_EASE_OUT };

/** `--transition-pane-enter`, `.pane-group-joining`: a joined pane folding into its new tab. */
export const GROUP_JOIN: Timing = { duration: 180, ...PANE_CURVE };

/** `--transition-group-join-fade`: the joining pane's fade, done before it is the size of a tab. */
export const GROUP_JOIN_FADE: Timing = { duration: 120, ...CSS_EASE_OUT };

/** `--transition-pane-enter`, `.pane-group-leaving`: a member opening out of its tab to the half it was dropped on. */
export const GROUP_LEAVE: Timing = { duration: 180, ...PANE_CURVE };

/** `--transition-group-leave-fade`: the member taken out fading in, over the first half of its opening. */
export const GROUP_LEAVE_FADE: Timing = { duration: 90, ...CSS_EASE_OUT };

/** `--transition-group-cue`: a Shift drag's lit target and ghosts coming in. */
export const GROUP_CUE: Timing = { duration: 100, ...CSS_EASE_OUT };

/**
 * `--group-ghost-opacity`: how strong a Shift drag's ghost is drawn, the tab
 * a join makes or the pane a leave puts in its half. Half, so what is under
 * it still reads.
 */
export const GROUP_GHOST_OPACITY = 0.5;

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

/** How long the copied text's wash shows, from the first frame, in its one flash. */
export const COPY_FLASH_ON_MS = 300;

/**
 * `copy-flash` (pane-layout.css): one flash, on at once and off after
 * `COPY_FLASH_ON_MS`, on `COPY_FLASH_MS`'s 450ms clock (infra/dom/copyFlash.ts),
 * so copy mode closes when the flash ends.
 */
export const COPY_FLASH: Timing = {
  duration: 450,
  easing: `steps(1, end): on at once, off at ${COPY_FLASH_ON_MS}ms`,
  ease: (t) => (t < COPY_FLASH_ON_MS / 450 ? 0 : 1),
};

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
 * a drawer, a tooltip, a toast or a peek going (each is unmounted,
 * with no leaving animation in its CSS), and whatever a finger drags (it follows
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

/**
 * A pane a zoom covers, fading where it is and settling to
 * `ZOOM_COLLAPSE_SCALE` about its own centre (`.pane-zoom-collapsing`); on
 * zoom out (`way` 'out', `.pane-zoom-expanding`) it comes back, after
 * `ZOOM_OTHERS_IN_DELAY` unless `delay` is 0 (a zoom undone mid-fade).
 */
export function zoomFade(
  tl: Timeline,
  el: HTMLElement,
  way: 'in' | 'out',
  at = 0,
  delay = way === 'out' ? ZOOM_OTHERS_IN_DELAY : 0,
) {
  const [from, to] = way === 'in' ? [1, 0] : [0, 1];
  const { duration, ease } = PANE_ZOOM_FADE;
  // The wait is the tween's own first stretch, held where it starts, so a
  // timeline seeked anywhere before it draws the pane at its start.
  const waited = (t: number) => {
    const ms = t * (delay + duration);
    return ms < delay ? 0 : ease((ms - delay) / duration);
  };
  tl.add(
    el,
    {
      opacity: { from, to },
      scale: { from: from || ZOOM_COLLAPSE_SCALE, to: to || ZOOM_COLLAPSE_SCALE },
      duration: delay + duration,
      ease: waited,
    },
    at,
  );
}

/** A float shown (`float-appear`) or going (`float-leave`): its opacity and its whole scale, about its centre. */
function floatShown(tl: Timeline, el: HTMLElement, shown: boolean, timing: Timing, at: number) {
  const [from, to] = shown ? [0, 1] : [1, 0];
  const [small, whole] = shown ? [FLOAT_SCALE, 1] : [1, FLOAT_SCALE];
  tl.add(
    el,
    {
      opacity: { from, to },
      scale: { from: small, to: whole },
      duration: timing.duration,
      ease: timing.ease,
    },
    at,
  );
}

/** A float opening: a fade from a whole scale a little short of its size. */
export const floatOpen = (tl: Timeline, el: HTMLElement, at = 0) =>
  floatShown(tl, el, true, FLOAT_APPEAR, at);

/** A float closing: the same fade and scale back, shorter, speeding up. */
export const floatClose = (tl: Timeline, el: HTMLElement, at = 0) =>
  floatShown(tl, el, false, FLOAT_LEAVE, at);

/** A timeline the check drives: it plays once for the eye, then is seeked. */
export const referenceTimeline = (): Timeline => createTimeline({ autoplay: false });
