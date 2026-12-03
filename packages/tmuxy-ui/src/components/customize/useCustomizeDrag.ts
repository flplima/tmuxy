/**
 * Pointer dragging for the Customize panel: a press on a row's grip, a few
 * pixels of travel, and the row is held. The area under the pointer and the
 * slot in its list come from the DOM; whether it takes the row and the edit a
 * drop makes come from `domain/ui/customizeDrag`. Escape, a lost pointer or a
 * drop outside every list (or outside the pane) puts the row back unchanged.
 * Near the top or bottom edge of the pane's box the panel scrolls, so a long
 * list can be crossed.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { DRAG_THRESHOLD_PX } from '../../domain/tabOverview';
import type { UiAreaId, UiLayout, UiLayoutEdit } from '../../domain/ui/layout';
import type { CustomizeRow } from '../../domain/ui/customize';
import { dropEdit, dropTargets, slotAt, type DragSource } from '../../domain/ui/customizeDrag';

/** A drag as the panel draws it. */
export interface CustomizeDragView {
  readonly source: DragSource;
  /** The areas that take the row: every other one is drawn as refusing it. */
  readonly takes: readonly UiAreaId[];
  /** The area under the pointer, and the slot in its list the row would land in. */
  readonly over: { readonly area: UiAreaId; readonly slot: number } | null;
}

interface Press {
  readonly source: DragSource;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  x: number;
  y: number;
  view: CustomizeDragView | null;
}

/** How near the panel's edge, in px, a held row scrolls it, and by how much per frame. */
const EDGE_PX = 40;
const EDGE_STEP_PX = 12;

/** The area at a point, when it is a list of this panel (not another pane's). */
function areaAt(panel: HTMLElement, x: number, y: number): UiAreaId | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-customize-area]');
  if (!el || !panel.contains(el)) return null;
  return (el.dataset.customizeArea as UiAreaId | undefined) ?? null;
}

/** The vertical centres of `area`'s placed rows, the held one left out. */
function rowCenters(panel: HTMLElement, area: UiAreaId, heldId: string): number[] {
  const rows = panel.querySelectorAll<HTMLElement>(
    `[data-customize-area="${area}"] > [data-drop-list] > [data-customize-item]`,
  );
  return Array.from(rows)
    .filter((row) => row.dataset.customizeItem !== heldId)
    .map((row) => {
      const r = row.getBoundingClientRect();
      return r.top + r.height / 2;
    });
}

function overAt(
  panel: HTMLElement | null,
  source: DragSource,
  x: number,
  y: number,
): CustomizeDragView['over'] {
  const area = panel && areaAt(panel, x, y);
  return area ? { area, slot: slotAt(rowCenters(panel, area, source.row.id), y) } : null;
}

/** Escape lets go of the held row, and does nothing else: the pane stays. */
function useEscapeLetsGo(held: boolean, cancel: () => void) {
  useEffect(() => {
    if (!held) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [held, cancel]);
}

/** Held near the panel's top or bottom edge, the panel scrolls, the pointer still or not. */
function useEdgeScroll(
  held: boolean,
  panelRef: RefObject<HTMLElement | null>,
  press: RefObject<Press | null>,
  update: (next: CustomizeDragView) => void,
) {
  useEffect(() => {
    if (!held) return;
    let frame = 0;
    const tick = () => {
      const panel = panelRef.current;
      const p = press.current;
      if (panel && p?.view) {
        const box = panel.getBoundingClientRect();
        const step =
          p.y < box.top + EDGE_PX ? -EDGE_STEP_PX : p.y > box.bottom - EDGE_PX ? EDGE_STEP_PX : 0;
        if (step !== 0) {
          panel.scrollTop += step;
          update({ ...p.view, over: overAt(panel, p.source, p.x, p.y) });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [held, panelRef, press, update]);
}

interface Options {
  layout: UiLayout;
  panelRef: RefObject<HTMLElement | null>;
  edit: (change: UiLayoutEdit | null) => void;
}

export function useCustomizeDrag({ layout, panelRef, edit }: Options) {
  const press = useRef<Press | null>(null);
  const [view, setView] = useState<CustomizeDragView | null>(null);

  const update = useCallback((next: CustomizeDragView | null) => {
    if (press.current) press.current.view = next;
    setView(next);
  }, []);

  const cancel = useCallback(() => {
    press.current = null;
    setView(null);
  }, []);

  const held = view !== null;
  useEscapeLetsGo(held, cancel);
  useEdgeScroll(held, panelRef, press, update);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, source: DragSource) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = {
      source,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      view: null,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || e.pointerId !== p.pointerId) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const travel = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
    if (!p.view && travel < DRAG_THRESHOLD_PX) return;
    const takes = p.view?.takes ?? dropTargets(layout, p.source);
    const over = overAt(panelRef.current, p.source, e.clientX, e.clientY);
    update({ source: p.source, takes, over });
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || e.pointerId !== p.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    cancel();
    const over = p.view?.over;
    if (over) edit(dropEdit(layout, p.source, over.area, over.slot));
  };

  /** The grip's handlers, for the row `row` of `area` (`placed`, or in its "Add an item" list). */
  const gripProps = (area: UiAreaId, row: CustomizeRow, placed: boolean) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onPointerDown(e, { area, row, placed }),
    onPointerMove,
    onPointerUp,
    onPointerCancel: cancel,
  });

  return { view, gripProps };
}

/** Whether the row `id` of `area` (placed, or in its "Add an item" list) is the one held. */
export function isHeld(
  view: CustomizeDragView | null,
  area: UiAreaId,
  id: string,
  placed: boolean,
): boolean {
  const source = view?.source;
  return !!source && source.area === area && source.row.id === id && source.placed === placed;
}

/** Whether `area` is where the held row would land now. */
export function landsIn(view: CustomizeDragView | null, area: UiAreaId): boolean {
  return !!view?.over && view.over.area === area && view.takes.includes(area);
}

/**
 * Where in `area`'s rows the insertion line goes: the index of the row it is
 * drawn above, `rows.length` below the last, -1 for none. The held row's
 * landing slot counts the rows without it.
 */
export function dropLineAt(
  view: CustomizeDragView | null,
  area: UiAreaId,
  rows: readonly CustomizeRow[],
): number {
  const slot = landsIn(view, area) ? (view?.over?.slot ?? -1) : -1;
  if (slot < 0) return -1;
  let other = 0;
  for (const [index, row] of rows.entries()) {
    if (isHeld(view, area, row.id, true)) continue;
    if (other++ === slot) return index;
  }
  return rows.length;
}

/** The drop said in words for a screen reader: the line is not the only cue. */
export function dragSentence(view: CustomizeDragView | null): string {
  if (!view) return '';
  const title = view.source.row.title;
  const over = view.over;
  if (!over) return `Holding ${title}. Drop it on a list, or press Escape.`;
  if (!view.takes.includes(over.area)) return `${over.area} does not take ${title}.`;
  return `Drop ${title} in ${over.area} at place ${over.slot + 1}.`;
}
