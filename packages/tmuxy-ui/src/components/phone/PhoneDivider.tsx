/**
 * PhoneDivider — the handle along the top of the phone's bottom sheet, upright
 * (the rules are domain/phoneSplit.ts). Dragged down it zooms the terminal,
 * the panes, their headers and tmux's status line growing together as one
 * picture from the top-left corner, as far as the sheet has room to give.
 * Dragged up it raises the sheet over the page and the tab strip, which keep
 * their size and fade to dark under it; let go, the sheet settles covering
 * them or back under the keys, and dragged down again it goes back.
 *
 * While the finger has it the handle writes the zoom and the lift straight
 * onto the page (`--phone-zoom`, and `--phone-sheet-lift` and
 * `--phone-sheet-cover` that styles/phone.css raises the sheet and fades what
 * is under it by, on the app container, which holds the strip and the page),
 * so the drag moves with the finger without a render per step; on
 * release the split goes to the machine, which keeps it per device and draws
 * the same thing, the stylesheet animating the sheet the rest of the way.
 */

import { memo, useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import {
  dragSplit,
  releaseSplit,
  sheetRise,
  type PhoneSplit,
  type SplitDrag,
  type SplitPosition,
} from '../../domain/phoneSplit';

interface Drag extends SplitDrag {
  pointerId: number;
  /** Where the finger was when the drag began. */
  y0: number;
  now: SplitPosition;
  lastY: number;
  lastAt: number;
  /** Downward speed at the last move, px/ms. */
  speed: number;
}

const LIFT = '--phone-sheet-lift';
const COVER = '--phone-sheet-cover';
/** How far a covering sheet rises: the page's height and the tab strip's. */
const RISE = '--phone-sheet-rise';

const appOf = (el: Element) => el.closest<HTMLElement>('.app-container');
const bodyOf = (el: Element) => el.closest<HTMLElement>('.app-body');
const stripOf = (el: Element) => appOf(el)?.querySelector<HTMLElement>('.phone-tab-strip') ?? null;

/** Draw a position while the finger has the handle. */
function paint(pty: HTMLElement, pos: SplitPosition, rise: number) {
  pty.style.setProperty('--phone-zoom', String(pos.zoom));
  pty.classList.toggle('is-zoomed', pos.zoom > 1);
  const app = appOf(pty);
  app?.style.setProperty(LIFT, `${pos.lift}px`);
  app?.style.setProperty(COVER, String(rise > 0 ? Math.min(1, pos.lift / rise) : 0));
}

/** Hand the page back to the state's classes, which animate from where the finger left it. */
function settle(pty: HTMLElement, split: PhoneSplit) {
  pty.style.setProperty('--phone-zoom', String(split.zoom));
  pty.classList.toggle('is-zoomed', split.zoom > 1);
  const app = appOf(pty);
  app?.style.removeProperty(LIFT);
  app?.style.removeProperty(COVER);
  const body = bodyOf(pty);
  if (!body) return;
  body.classList.toggle('is-collapsed', split.collapsed);
  delete body.dataset.sheetDragging;
}

/** The terminal's height at its own size, the most it can grow to, the page's and the strip's. */
function measure(
  top: HTMLElement | null,
  pty: HTMLElement | null,
  lower: HTMLElement | null,
  handle: HTMLElement,
): Pick<SplitDrag, 'base' | 'room' | 'page' | 'strip'> | null {
  const picture = pty?.querySelector<HTMLElement>('.phone-picture');
  if (!pty || !picture) return null;
  return {
    base: picture.offsetHeight,
    room: pty.clientHeight + Math.max(0, (lower?.clientHeight ?? 0) - handle.offsetHeight),
    page: top?.offsetHeight ?? 0,
    strip: stripOf(pty)?.offsetHeight ?? 0,
  };
}

/** A covering sheet's rise, which a keyboard or the type's size changes: kept on the app. */
function useSheetRise(topRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const top = topRef.current;
    const app = top && appOf(top);
    if (!top || !app) return;
    const strip = stripOf(top);
    const observer = new ResizeObserver(() => {
      const rise = sheetRise({ page: top.offsetHeight, strip: strip?.offsetHeight ?? 0 });
      app.style.setProperty(RISE, `${rise}px`);
    });
    observer.observe(top);
    if (strip) observer.observe(strip);
    return () => {
      observer.disconnect();
      app.style.removeProperty(RISE);
    };
  }, [topRef]);
}

export const PhoneDivider = memo(function PhoneDivider({
  topRef,
  ptyRef,
  lowerRef,
}: {
  topRef: RefObject<HTMLDivElement | null>;
  ptyRef: RefObject<HTMLDivElement | null>;
  lowerRef: RefObject<HTMLDivElement | null>;
}) {
  const send = useAppSend();
  const zoom = useAppSelector((ctx) => ctx.phoneZoom);
  const collapsed = useAppSelector((ctx) => ctx.phoneCollapsed);
  const dragRef = useRef<Drag | null>(null);

  useSheetRise(topRef);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const box = measure(topRef.current, ptyRef.current, lowerRef.current, e.currentTarget);
    if (!box) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = { zoom, collapsed };
    dragRef.current = {
      ...box,
      start,
      now: { zoom, lift: collapsed ? sheetRise(box) : 0 },
      pointerId: e.pointerId,
      y0: e.clientY,
      lastY: e.clientY,
      lastAt: e.timeStamp,
      speed: 0,
    };
    e.currentTarget.dataset.dragging = 'true';
    const body = bodyOf(e.currentTarget);
    if (body) body.dataset.sheetDragging = 'true';
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const pty = ptyRef.current;
    if (!drag || !pty || e.pointerId !== drag.pointerId) return;
    if (e.timeStamp > drag.lastAt)
      drag.speed = (e.clientY - drag.lastY) / (e.timeStamp - drag.lastAt);
    drag.lastY = e.clientY;
    drag.lastAt = e.timeStamp;
    drag.now = dragSplit(drag, e.clientY - drag.y0);
    paint(pty, drag.now, sheetRise(drag));
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const pty = ptyRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    delete e.currentTarget.dataset.dragging;
    const split = releaseSplit(drag, drag.now, drag.speed);
    if (pty) settle(pty, split);
    send({ type: 'SET_PHONE_SPLIT', zoom: split.zoom, collapsed: split.collapsed });
  };

  return (
    <div
      className="phone-divider"
      data-testid="phone-divider"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Drag down to zoom the terminal, or up to raise this sheet over it"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <i className="phone-divider-handle" />
    </div>
  );
});
