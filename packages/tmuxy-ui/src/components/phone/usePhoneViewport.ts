/**
 * The phone layout and the phone's own keyboard.
 *
 * A phone keyboard covers the bottom of the page rather than resizing it (iOS,
 * and Chrome on Android by default): the layout viewport keeps its height and
 * only the visual viewport — the part not under the keyboard — shrinks. So the
 * app follows the visual viewport: its size and offset go on the root as
 * `--app-height` / `--app-top` (standalone.css pins `#root` to them), and the
 * page is laid out in what the user can see.
 *
 * Installed on an iPhone with the status bar drawn over the page, iOS reports
 * the visible height — the visual viewport, `innerHeight`, `100dvh` — short by
 * the status bar's height while the page runs to the screen's bottom edge, so
 * the root stopped that far above it and left a blank band at the bottom;
 * `standaloneShortfall` puts the slice back.
 */

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { dot, TERMINAL_CURSOR } from '../../infra/dom/terminalDom';

const PHONE_CLASS = 'tmuxy-phone';
/** On the root while a keyboard covers the page's bottom (the styles make way). */
const KEYBOARD_CLASS = 'tmuxy-keyboard-up';

/**
 * Upright with the keyboard up, Safari's address shrinks to a pill floating
 * between the page and the keyboard, and the pill takes every touch in the
 * page's last 18px too, across the whole width: a tap there puts the keyboard
 * away and the page never hears of it (measured on iOS 26.5).
 */
const SAFARI_PILL_REACH_PX = 18;

/** What the page's bottom edge keeps clear of, in CSS px, above a keyboard. */
export function keyboardGap(at: {
  keyboard: boolean;
  /** `navigator.standalone`: false in a tab on iOS, true installed, absent elsewhere. */
  standalone: boolean | undefined;
  width: number;
  height: number;
}): number {
  const pill = at.keyboard && at.standalone === false && at.height > at.width;
  return pill ? SAFARI_PILL_REACH_PX : 0;
}

/** What the page knows of its height in an installed app, in CSS px. */
export interface StandaloneHeights {
  /** Running as an installed app (`display-mode: standalone`). */
  standalone: boolean;
  /** The screen's full height for the page: `100lvh`. */
  large: number;
  /** `window.innerHeight`. */
  inner: number;
  /** The visual viewport's height. */
  visual: number;
  /** `env(safe-area-inset-top)`: the status bar over the page. */
  insetTop: number;
}

/**
 * The height iOS leaves out of what it reports in an installed app whose
 * status bar is drawn over the page: the reported height falls short of the
 * screen's by the status bar's height, exactly. Only with the keyboard down —
 * a keyboard shrinks the visual viewport and nothing else, and what it leaves
 * is laid out as reported. A browser tab, and a keyboard that really resizes
 * the page (Android's), never match.
 */
export function standaloneShortfall(h: StandaloneHeights): number {
  if (!h.standalone || h.insetTop <= 0) return 0;
  if (h.visual < h.inner - 1) return 0;
  const short = h.large - h.inner;
  return Math.abs(short - h.insetTop) <= 2 ? short : 0;
}

/** The visual viewport as the browser reports it, and the page's last unzoomed pin. */
export interface ViewportReading {
  height: number;
  offsetTop: number;
  /** `visualViewport.scale`: the pinch zoom. */
  scale: number;
  inner: number;
}

export interface ViewportPin {
  height: number;
  top: number;
  keyboard: boolean;
}

/** A pinch zoom shows less of the page; anything over this is one. */
const ZOOM_EPSILON = 0.01;

/** The page is pinch-zoomed: the visual viewport's scale is above 1. */
export function isPinchZoomed(scale = globalThis.visualViewport?.scale ?? 1): boolean {
  return scale > 1 + ZOOM_EPSILON;
}

/**
 * What the app pins itself to. Unzoomed, the visual viewport. Pinch-zoomed it
 * is smaller by the zoom whatever the keyboard does, and its offset moves with
 * every pan, so the app keeps the `last` pin: only a keyboard under a zoom
 * shows, as the visual height in layout px (`height * scale`) falling short
 * of `inner`, and it shrinks the app by that much, the top left where it was.
 */
export function pinViewport(read: ViewportReading, last: ViewportPin): ViewportPin {
  if (!isPinchZoomed(read.scale)) {
    return {
      height: read.height,
      top: read.offsetTop,
      keyboard: read.height < read.inner - 1,
    };
  }
  const layout = read.height * read.scale;
  const keyboard = layout < read.inner - read.scale;
  if (keyboard) return { height: layout, top: last.top, keyboard };
  return { height: last.keyboard ? read.inner : last.height, top: last.top, keyboard };
}

/** `100lvh` and the top safe-area inset, read off an invisible probe. */
function measureProbe(): { large: number; insetTop: number } {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;' +
    'height:100vh;height:100lvh;padding-top:env(safe-area-inset-top,0px);box-sizing:content-box';
  document.body.appendChild(probe);
  const insetTop = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  const large = probe.getBoundingClientRect().height - insetTop;
  probe.remove();
  return { large, insetTop };
}

/** Pin the app to the visual viewport while `enabled` (the phone layout). */
export function useVisualViewport(enabled: boolean): void {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    if (!enabled) return;
    root.classList.add(PHONE_CLASS);
    // The screen's height and the status bar's change only on a rotation (a
    // window resize), not on every scroll of the visual viewport.
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    let full = standalone ? measureProbe() : null;
    let pin: ViewportPin = { height: window.innerHeight, top: 0, keyboard: false };
    const update = () => {
      pin = pinViewport(
        {
          height: viewport?.height ?? window.innerHeight,
          offsetTop: viewport?.offsetTop ?? 0,
          scale: viewport?.scale ?? 1,
          inner: window.innerHeight,
        },
        pin,
      );
      const visual = pin.height;
      const shortfall = full
        ? standaloneShortfall({ standalone, inner: window.innerHeight, visual, ...full })
        : 0;
      root.style.setProperty('--app-height', `${visual + shortfall}px`);
      // A keyboard shrinks the visual viewport and nothing else.
      root.classList.toggle(KEYBOARD_CLASS, pin.keyboard);
      root.style.setProperty('--app-top', `${pin.top}px`);
      const gap = keyboardGap({
        keyboard: pin.keyboard,
        standalone: (navigator as Navigator & { standalone?: boolean }).standalone,
        width: window.innerWidth,
        height: window.innerHeight,
      });
      root.style.setProperty('--keyboard-gap', `${gap}px`);
    };
    const rotated = () => {
      if (standalone) full = measureProbe();
      update();
    };
    update();
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', rotated);
    return () => {
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', rotated);
      root.classList.remove(PHONE_CLASS, KEYBOARD_CLASS);
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-top');
      root.style.removeProperty('--keyboard-gap');
    };
  }, [enabled]);
}

/**
 * Scroll `ref` — a terminal cut short by the space it has (a keyboard up) — so
 * the cursor's row is in view a row above the bottom edge, with as much as
 * fits of the output above it. Zoomed, `xRef` is the doubled grid's sideways
 * viewport, scrolled too when the cursor's column has left it — once the
 * cursor has moved or the box has got shorter, never just because the zoom
 * came on: a double tap zooms around the point tapped (usePhoneZoomScroll),
 * and following the cursor then took the view straight back to it.
 */
export function useCursorInView(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  cursorKey: string,
  xRef: RefObject<HTMLElement | null> | null = null,
): void {
  const lastKey = useRef<string | null>(null);
  const lastHeight = useRef(0);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!enabled || !box) return;
    const moved = lastKey.current !== null && lastKey.current !== cursorKey;
    lastKey.current = cursorKey;
    const follow = () => {
      const shorter = box.clientHeight < lastHeight.current - 1;
      lastHeight.current = box.clientHeight;
      const cursor =
        box.querySelector(`.pane-active ${dot(TERMINAL_CURSOR)}`) ??
        box.querySelector(dot(TERMINAL_CURSOR));
      if (!cursor) return;
      const frame = box.getBoundingClientRect();
      const at = cursor.getBoundingClientRect();
      const bottom = at.bottom - frame.top + box.scrollTop;
      // The browser clamps it to what there is to scroll.
      box.scrollTop = Math.max(0, bottom + at.height - box.clientHeight);
      const sideways = xRef?.current;
      if (!sideways || !(moved || shorter)) return;
      const view = sideways.getBoundingClientRect();
      if (at.left < view.left) sideways.scrollLeft -= view.left - at.left + at.width * 4;
      else if (at.right > view.right) sideways.scrollLeft += at.right - view.right + at.width * 4;
    };
    follow();
    // The cursor's own element moves in the same commit or the next frame.
    const frame = requestAnimationFrame(follow);
    const observer = new ResizeObserver(follow);
    observer.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref, enabled, cursorKey, xRef]);
}

/**
 * The phone's zoom: `xRef` is the viewport the zoomed picture scrolls
 * sideways in, `yRef` the terminal box that scrolls up and down when the
 * picture is taller than it. A double tap zooms in around `at` (client px, or
 * the middle when none), both scrolled so that point sits in the middle of
 * the view; the bar's zoom has no point and grows the picture from its
 * top-left corner, where the scroll already is. Back at its own size, both go
 * back to the corner. The scaling itself is the stylesheet's
 * (`.phone-pty.is-zoomed`).
 */
export function usePhoneZoomScroll(
  xRef: RefObject<HTMLElement | null>,
  yRef: RefObject<HTMLElement | null>,
  zoom: number,
  at: { x: number | null; y: number | null } | null,
): void {
  useLayoutEffect(() => {
    const sideways = xRef.current;
    const upright = yRef.current;
    if (!sideways || !upright) return;
    if (zoom <= 1) {
      sideways.scrollTo(0, 0);
      upright.scrollTo(0, 0);
      return;
    }
    if (!at) return;
    const frame = sideways.getBoundingClientRect();
    const box = upright.getBoundingClientRect();
    const x = at.x ?? frame.left + frame.width / 2;
    const y = at.y ?? box.top + box.height / 2;
    sideways.scrollTo({ left: (x - frame.left) * zoom - frame.width / 2 });
    upright.scrollTo({ top: (y - frame.top) * zoom - box.height / 2 });
  }, [xRef, yRef, zoom, at]);
}
