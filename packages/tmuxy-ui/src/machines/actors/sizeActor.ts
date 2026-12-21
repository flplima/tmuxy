/**
 * The size actor: the window, the observed container and the measured cell,
 * turned into the size this client asks tmux for.
 */

import { fromCallback, type AnyActorRef } from 'xstate';
import { calculateTargetSize } from '../../infra/dom/targetSize';
import type { CellMetrics } from '../../infra/dom/cellMetrics';
import {
  phoneCell,
  phoneGridSize,
  phoneLandscapeCell,
  phoneMediaQuery,
  phonePortraitRows,
  rootFontPx,
  type PhoneCell,
} from '../../infra/dom/phoneLayout';
import { rowHeightAt } from '../../infra/fontSizeManager';
import { cancelScheduled, scheduleOnce } from '../../infra/generation';
import { STYLESHEET_LOADED_EVENT, stylesheetsSettled } from '../../infra/themeManager';

export type SizeActorEvent =
  | { type: 'OBSERVE_CONTAINER'; element: HTMLElement }
  /**
   * Send the size again even if unchanged: the connection is new, or what the
   * machine asks tmux for has changed.
   */
  | { type: 'RESEND_SIZE' }
  /** Whether the layout draws a key row: a phone held sideways leaves room for it. */
  | { type: 'SET_KEY_ROW'; shown: boolean }
  /**
   * The pixels a phone's grid takes past its cells for the theme's inner pane
   * padding (domain/paneSlack.ts `paddingRoom`): its 80 columns and 24 rows
   * are cut from what is left.
   */
  | { type: 'SET_GRID_ROOM'; width: number; height: number }
  | { type: 'REMEASURE' };

export interface SizeActorInput {
  parent: AnyActorRef;
}

/**
 * Measures the terminal font inside `host` (the observed pane container once
 * it exists, `document.body` before that) — see infra/dom/cellMetrics.ts.
 */
export interface MeasureFn {
  (host?: HTMLElement): CellMetrics;
}

const RESIZE_DEBOUNCE_MS = 100;

/**
 * The longest the first size waits for the theme's stylesheets (and a padded
 * theme's font): a sheet that neither loads nor fails must not keep the state
 * from being fetched.
 */
const STYLESHEET_WAIT_MS = 1000;

/** The theme's inner pane padding (`--pane-padding`, styles.css), in pixels. */
function readPanePadding(): number {
  const value = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--pane-padding'),
  );
  return Number.isFinite(value) ? value : 0;
}

export interface SizeActorOptions {
  /**
   * Take the phone layout (or not) whatever the media query says — for a
   * story, whose frame is not the viewport the query reads.
   */
  phoneLayout?: boolean;
  /** Hold that phone sideways (or not), the same way. */
  phoneLandscape?: boolean;
}

export function createSizeActor(measureFn: MeasureFn, options: SizeActorOptions = {}) {
  return fromCallback<SizeActorEvent, SizeActorInput>(({ input, receive }) => {
    let containerObserver: ResizeObserver | null = null;
    // The app body (sidebar columns + pane grid). Its width is what the
    // docked/overlay decision must read: the pane container's own width already
    // depends on that decision, and deciding from it oscillates.
    let bodyObserver: ResizeObserver | null = null;
    const resizeDebounce = {};
    let lastCols = 0;
    let lastRows = 0;

    let containerWidth: number | undefined;
    let containerHeight: number | undefined;
    // The element the grid renders in; measurements happen inside it so any
    // inherited property that changes the advance is part of the measurement.
    let measureHost: HTMLElement | undefined;

    // The phone layout (infra/dom/phoneLayout.ts): the cell is whatever fits 80
    // columns across the container, and the window asked for is fixed.
    const query = options.phoneLayout === undefined ? phoneMediaQuery() : null;
    let phone = options.phoneLayout ?? query?.matches ?? false;

    // The screen with no keyboard up: the tallest the app body has been at
    // its current width (the window's, until the body is observed). A keyboard
    // makes the visible area shorter but never narrower, and turning the phone
    // changes the width, which starts the record again. Held sideways is read
    // from it too, not from `(orientation: landscape)`: that compares the
    // window's own sides, and a keyboard up on a portrait phone left it wider
    // than tall. The body's first size replaces the window's, whatever the
    // width: the window's height counts the tab strip above the body, which
    // the terminal cannot have.
    let screenWidth = window.innerWidth;
    let screenHeight = window.innerHeight;
    let bodyObserved = false;
    const trackScreen = (width: number, height: number, fresh = false) => {
      if (fresh || width !== screenWidth) {
        screenWidth = width;
        screenHeight = height;
      } else {
        screenHeight = Math.max(screenHeight, height);
      }
    };
    const sideways = () => options.phoneLandscape ?? screenWidth > screenHeight;
    let landscape = sideways();
    let keyRow = true;
    const sendLayout = () => input.parent.send({ type: 'SET_PHONE_LAYOUT', phone, landscape });
    sendLayout();

    // Measure the cell and send immediately. The snapped width is the grid's
    // charWidth; the gap is the letter-spacing that makes text advance by it.
    // On a phone the measurement is the root font's (the container carries the
    // fitted one), read as an advance per pixel of font size.
    const measure = () => measureFn(phone ? undefined : measureHost);
    let metrics = measureFn();
    let fontPx = rootFontPx();
    let rowHeight = rowHeightAt(fontPx);
    let room = { width: 0, height: 0 };
    let sentCell = '';
    const currentPhoneCell = (): PhoneCell | null => {
      if (!phone) return null;
      const advance = metrics.advance / fontPx;
      const grid = phoneGridSize(fontPx);
      return landscape
        ? phoneLandscapeCell(screenWidth, screenHeight, advance, keyRow, room, grid)
        : containerWidth
          ? phoneCell(containerWidth - room.width, advance, grid.cols)
          : null;
    };

    const phoneTargetSize = (): { cols: number; rows: number } => {
      const grid = phoneGridSize(fontPx);
      if (landscape) return grid;
      const cell = currentPhoneCell();
      if (!cell) return grid;
      return {
        cols: grid.cols,
        rows: phonePortraitRows(screenHeight, cell, keyRow, room.height),
      };
    };

    const sendCharSize = () => {
      const cell = currentPhoneCell();
      const event = cell
        ? {
            type: 'SET_CHAR_SIZE' as const,
            charWidth: cell.cellWidth,
            charHeight: cell.rowHeight,
            cellGap: cell.cellGap,
            gridFontSize: cell.fontSize,
          }
        : {
            type: 'SET_CHAR_SIZE' as const,
            charWidth: metrics.cellWidth,
            charHeight: rowHeight,
            cellGap: metrics.cellGap,
          };
      const key = JSON.stringify(event);
      if (key === sentCell) return;
      sentCell = key;
      input.parent.send(event);
    };

    sendCharSize();

    const remeasure = () => {
      const next = measure();
      const nextFontPx = rootFontPx();
      const nextRow = rowHeightAt(nextFontPx);
      const sameWidth = next.cellWidth === metrics.cellWidth && next.cellGap === metrics.cellGap;
      if (sameWidth && nextRow === rowHeight && nextFontPx === fontPx) return;
      metrics = next;
      fontPx = nextFontPx;
      rowHeight = nextRow;
      sendCharSize();
      lastCols = 0;
      lastRows = 0;
      updateTargetSize();
    };

    // The first measurement may have used a fallback font.
    document.fonts.ready.then(remeasure);

    // A theme's inner pane padding: the window gives up the room for it.
    let sentPadding: number | null = null;
    const sendPanePadding = () => {
      const padding = readPanePadding();
      if (padding === sentPadding) return;
      sentPadding = padding;
      input.parent.send({ type: 'SET_PANE_PADDING', padding });
    };

    // The first size waits for the theme's stylesheets, whose padding and font
    // decide it: asked for before, tmux took a size without the padding and
    // then, once the sheet was in, the one with it. The sheets are the app's
    // own and are in long before a state could be. A theme that pads its
    // panes is fetched with no size (`fetchState`), and its first state reports
    // the one this sends: it also waits for the font the theme draws in, which
    // only starts loading once its sheet is in.
    let held = !stylesheetsSettled();
    const holdLimit = {};
    const release = () => {
      if (!held) return;
      held = false;
      cancelScheduled(holdLimit);
      sendPanePadding();
      updateTargetSize();
    };
    if (held) scheduleOnce(holdLimit, STYLESHEET_WAIT_MS, release);
    const settle = () => {
      if (readPanePadding() > 0) {
        document.fonts.ready.then(() => {
          remeasure();
          release();
        });
      } else {
        release();
      }
    };
    if (!held) sendPanePadding();

    // A theme may draw the terminal in a font of its own, and pad its panes:
    // measured once its sheet is in, and again once the font the measurement
    // asked for loads.
    const handleStylesheet = () => {
      sendPanePadding();
      remeasure();
      if (held && stylesheetsSettled()) settle();
      document.fonts.ready.then(remeasure);
    };
    window.addEventListener(STYLESHEET_LOADED_EVENT, handleStylesheet);

    const updateTargetSize = (resend = false) => {
      if (held) return;
      const { cols, rows } = phone
        ? phoneTargetSize()
        : calculateTargetSize(metrics.cellWidth, rowHeight, containerWidth, containerHeight);
      if (resend || cols !== lastCols || rows !== lastRows) {
        lastCols = cols;
        lastRows = rows;
        input.parent.send({ type: 'SET_TARGET_SIZE', cols, rows, ...(resend && { resend }) });
      }
    };

    // A container being dragged passes through every size on the way: tmux
    // is asked for the one it comes to rest at, not for a resize and a
    // redraw of every pane at each step.
    const updateTargetSizeOnceStill = () => {
      scheduleOnce(resizeDebounce, RESIZE_DEBOUNCE_MS, updateTargetSize);
    };

    updateTargetSize();

    // The screen changed size: turning the phone is the other layout and a
    // cell cut the other way; upright rows and a landscape cell follow the
    // keyboard-free height it records.
    const screenChanged = (width: number, height: number, fresh = false) => {
      const prevHeight = screenHeight;
      const prevLandscape = landscape;
      trackScreen(width, height, fresh);
      if (sideways() !== landscape) {
        landscape = sideways();
        sendLayout();
      }
      if (phone) {
        sendCharSize();
        if (fresh || landscape !== prevLandscape || screenHeight !== prevHeight) {
          updateTargetSize();
        }
      }
    };

    const handleResize = () => {
      if (!bodyObserved) screenChanged(window.innerWidth, window.innerHeight);
      updateTargetSizeOnceStill();
    };
    window.addEventListener('resize', handleResize);

    const handlePhoneChange = (e: MediaQueryListEvent) => {
      phone = e.matches;
      sendLayout();
      metrics = measure();
      fontPx = rootFontPx();
      rowHeight = rowHeightAt(fontPx);
      sendCharSize();
      lastCols = 0;
      lastRows = 0;
      updateTargetSize();
    };
    query?.addEventListener('change', handlePhoneChange);

    const refreshPhoneSize = () => {
      if (!phone) return;
      sendCharSize();
      if (!landscape) updateTargetSize();
    };

    const observeContainer = (element: HTMLElement) => {
      // Measured beside the container, not in it: the container carries
      // the grid's own font when it is fitted to the window (App.tsx), and
      // a cell measured in that font would be fitted again on every pass.
      measureHost = element.parentElement ?? element;
      remeasure();
      containerObserver?.disconnect();
      containerObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        // The container's first measurement is the size the state is
        // fetched at; every later one is a container on the move.
        const first = containerWidth === undefined;
        containerWidth = entry.contentRect.width;
        containerHeight = entry.contentRect.height;
        input.parent.send({
          type: 'SET_CONTAINER_SIZE',
          width: containerWidth,
          height: containerHeight,
        });
        // On a phone the width is what the cell is cut from.
        if (phone) sendCharSize();
        if (first) updateTargetSize();
        else updateTargetSizeOnceStill();
      });
      containerObserver.observe(element);

      bodyObserver?.disconnect();
      const body = element.closest('.app-body') ?? element.parentElement;
      if (!body) return;
      bodyObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const first = !bodyObserved;
        bodyObserved = true;
        screenChanged(entry.contentRect.width, entry.contentRect.height, first);
        input.parent.send({ type: 'SET_BODY_SIZE', width: entry.contentRect.width });
      });
      bodyObserver.observe(body);
    };

    receive((event) => {
      switch (event.type) {
        case 'SET_GRID_ROOM':
          if (event.width === room.width && event.height === room.height) return;
          room = { width: event.width, height: event.height };
          refreshPhoneSize();
          return;
        case 'OBSERVE_CONTAINER':
          observeContainer(event.element);
          return;
        case 'RESEND_SIZE':
          updateTargetSize(true);
          return;
        case 'SET_KEY_ROW':
          if (keyRow === event.shown) return;
          keyRow = event.shown;
          refreshPhoneSize();
          return;
        case 'REMEASURE':
          remeasure();
          return;
      }
    });

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener(STYLESHEET_LOADED_EVENT, handleStylesheet);
      cancelScheduled(holdLimit);
      query?.removeEventListener('change', handlePhoneChange);
      cancelScheduled(resizeDebounce);
      containerObserver?.disconnect();
      bodyObserver?.disconnect();
    };
  });
}
