import {
  rowHeightAt,
  smallFontSize,
  terminalFontSize,
  type GridType,
} from '../../infra/fontSizeManager';
import { sidebarCellMetrics } from '../../infra/dom/cellMetrics';
import { phoneGridSize } from '../../infra/dom/phoneLayout';
import { CHAR_HEIGHT } from '../../constants/layout';
import type { AppMachineContext } from '../types/context';
import { phoneBottomViews, shownPhoneView, type PhoneView } from '../../domain/ui/phoneAreas';
import type { TmuxPane } from '../../domain/client';
import { createMemoizedSelector } from './memoize';
import type { TabDrop } from '../drag/tabStripDrop';
import type { GroupDrop } from '../drag/groupDrop';
import { liftedPanes, type StackSlot } from '../drag/stackDrop';
import type { StackShift } from '../drag/stackShift';
import type { PaneId } from '../../domain/ids';
import { gridExtent } from '../../domain/paneGeometry';
import type { Side } from '../../domain/paneGeometry';
import { dragCells, resizedBand } from '../resize/limits';
import { DEFAULT_CHAR_WIDTH } from '../constants';

/**
 * The active window's panes as they are drawn: a resize in progress shows its
 * local preview, and a dragged pane stays where it started.
 */
function selectPreviewPanesUncached(context: AppMachineContext): TmuxPane[] {
  const { panes, resize, drag, charWidth, charHeight, activeWindowId, activePaneId } = context;

  const activePanes: TmuxPane[] = [];
  for (const pane of panes) {
    if (activeWindowId && pane.windowId !== activeWindowId) continue;

    let result = pane;
    const shouldBeActive = pane.tmuxId === activePaneId;
    const needsActiveUpdate = pane.active !== shouldBeActive;
    const needsDragOverride = drag && pane.tmuxId === drag.draggedPaneId;

    if (needsActiveUpdate || needsDragOverride) {
      result = { ...pane };
      if (needsActiveUpdate) result.active = shouldBeActive;
      if (needsDragOverride) {
        result.x = drag!.originalX;
        result.y = drag!.originalY;
        result.width = drag!.originalWidth;
        result.height = drag!.originalHeight;
      }
    }
    activePanes.push(result);
  }

  if (!resize) {
    return activePanes;
  }

  // The band is rebuilt from the geometry frozen at the start, never the live
  // panes: tmux's intermediate %layout-change events during a resize are
  // inconsistent (a pane it is not resizing briefly reports y=0, which paneBox
  // turns into a dropped header row), and drawing them made the grid wobble.
  const { paneId, handle, originalGeometry, bandGeometry } = resize;

  if (!activePanes.some((p) => p.tmuxId === paneId)) {
    return activePanes;
  }

  // The same clamp the machine puts on the commands, so the drawn band is the
  // layout tmux is being asked for.
  const band = resizedBand(bandGeometry, paneId, handle, dragCells(resize, charWidth, charHeight));

  return activePanes.map((pane) => {
    const frozen = originalGeometry[pane.tmuxId];
    if (!frozen) return pane; // pane appeared mid-resize; leave as-is
    return { ...pane, ...(band[pane.tmuxId] ?? frozen) };
  });
}

/** Everything the preview panes are computed from: the memo key of every selector built on them. */
export const previewInputs = (ctx: AppMachineContext) => ({
  panes: ctx.panes,
  resize: ctx.resize,
  drag: ctx.drag,
  charWidth: ctx.charWidth,
  charHeight: ctx.charHeight,
  activeWindowId: ctx.activeWindowId,
  activePaneId: ctx.activePaneId,
});

export const selectPreviewPanes = createMemoizedSelector(previewInputs, selectPreviewPanesUncached);

export function selectPanes(context: AppMachineContext): TmuxPane[] {
  return context.panes;
}

/**
 * Where the dragged pane's ghost is drawn: its original position at first,
 * the target position after each swap.
 */
export function selectDropTarget(context: AppMachineContext): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null {
  if (!context.drag) return null;

  return {
    x: context.drag.ghostX,
    y: context.drag.ghostY,
    width: context.drag.ghostWidth,
    height: context.drag.ghostHeight,
  };
}

export function selectDraggedPaneId(context: AppMachineContext): string | null {
  return context.drag?.draggedPaneId ?? null;
}

/** Where a pane being dragged over the tab strip would land, if it is there. */
export function selectTabDrop(context: AppMachineContext): TabDrop | null {
  return context.drag?.tabDrop ?? null;
}

/** Where in a pane group a pane being dragged over a header would go, if anywhere. */
export function selectGroupDrop(context: AppMachineContext): GroupDrop | null {
  return context.drag?.groupDrop ?? null;
}

/** Whether the drag in progress has Shift held: about pane groups, its pane kept in place. */
export function selectShiftDrag(context: AppMachineContext): boolean {
  return context.drag?.shift ?? false;
}

/**
 * The panes a drag in a stack lifts, kept where they are and faint: a
 * folded card's row (both halves of a row side by side), and a pane of the
 * open row Shift-dragged to join the fold area.
 */
export const selectStackLifted = createMemoizedSelector(
  (context: AppMachineContext) => ({
    stack: context.drag?.stack,
    join: context.drag?.stackShift?.kind === 'join' ? context.drag.draggedPaneId : null,
  }),
  (context: AppMachineContext): readonly PaneId[] | null => {
    const drag = context.drag;
    if (drag?.stack) return liftedPanes(drag.stack);
    return drag?.stackShift?.kind === 'join' ? [drag.draggedPaneId] : null;
  },
);

/** Where a Shift drag in a stack would leave it or join it. */
export function selectStackShift(context: AppMachineContext): StackShift | null {
  return context.drag?.stackShift ?? null;
}

/** Where a folded card's drag would move its row, and the line that shows it. */
export function selectStackSlot(context: AppMachineContext): StackSlot | null {
  return context.drag?.stackSlot ?? null;
}

/** The pane a Shift drag would join, which draws a ghost of the new tab in its header. */
export function selectShiftJoinTarget(context: AppMachineContext): PaneId | null {
  const drag = context.drag;
  if (!drag?.shift || drag.memberDrag || drag.groupDrop?.kind !== 'join') return null;
  return drag.groupDrop.anchorPaneId;
}

/** A parked member's Shift drag over a pane: where it would leave to. */
export interface ShiftLeave {
  paneId: PaneId;
  targetId: PaneId;
  side: Side;
}

export const selectShiftLeave = createMemoizedSelector(
  (context: AppMachineContext) => ({
    shift: context.drag?.shift,
    member: context.drag?.memberDrag,
    paneId: context.drag?.draggedPaneId,
    targetId: context.drag?.targetPaneId,
    side: context.drag?.leaveSide,
  }),
  (context: AppMachineContext): ShiftLeave | null => {
    const drag = context.drag;
    if (!drag?.shift || !drag.memberDrag || !drag.targetPaneId || !drag.leaveSide) return null;
    return { paneId: drag.draggedPaneId, targetId: drag.targetPaneId, side: drag.leaveSide };
  },
);

export function selectDragOffsetX(context: AppMachineContext): number {
  if (!context.drag) return 0;
  return context.drag.currentX - context.drag.startX;
}

export function selectDragOffsetY(context: AppMachineContext): number {
  if (!context.drag) return 0;
  return context.drag.currentY - context.drag.startY;
}

/** The content box the pane area lays itself out in. */
export const selectContainerSize = createMemoizedSelector(
  (context: AppMachineContext) => ({
    width: context.containerWidth,
    height: context.containerHeight,
  }),
  (context: AppMachineContext): { width: number; height: number } => ({
    width: context.containerWidth,
    height: context.containerHeight,
  }),
);

/**
 * The theme's inner pane padding as drawn: where this client sizes the window
 * to its own container (the `smallest` policy), and on a phone, whose 80
 * columns are cut narrower for it instead (`selectPaddingTakesCells`). A grid
 * sized for another client or fixed by `@tmuxy-size` has no room to give.
 */
export function selectPanePadding(
  context: Pick<AppMachineContext, 'panePadding' | 'phoneLayout' | 'sizePolicy'>,
): number {
  if (context.phoneLayout) return context.panePadding;
  return context.sizePolicy.mode !== 'smallest' ? 0 : context.panePadding;
}

/**
 * Whether the padding is paid in cells the window gives up. Not on a phone:
 * its window is always 80 × 24, and its cell is cut from the width less the
 * room (sizeActor's `SET_GRID_ROOM`).
 */
export function selectPaddingTakesCells(
  context: Pick<AppMachineContext, 'panePadding' | 'phoneLayout' | 'sizePolicy'>,
): boolean {
  return !context.phoneLayout && selectPanePadding(context) > 0;
}

export const selectGridDimensions = createMemoizedSelector(
  (context: AppMachineContext) => ({
    totalWidth: context.totalWidth,
    totalHeight: context.totalHeight,
    charWidth: context.charWidth,
    charHeight: context.charHeight,
  }),
  (context: AppMachineContext) => ({
    totalWidth: context.totalWidth,
    totalHeight: context.totalHeight,
    charWidth: context.charWidth,
    charHeight: context.charHeight,
  }),
);

const cellInputs = (context: AppMachineContext) =>
  [context.measuredCell, context.baseFontSize, context.terminalFontOffset] as const;

/** The size the measured cell was measured at: the panes' text. */
const measuredFontPx = (context: AppMachineContext) =>
  terminalFontSize(context.baseFontSize, context.terminalFontOffset);

/** The measured cell scaled to a font of `fontSize`, and its row. */
function cellAt(context: AppMachineContext, measuredPx: number, fontSize: number) {
  const { charWidth, cellGap } = context.measuredCell;
  return sidebarCellMetrics(
    { charWidth: charWidth || DEFAULT_CHAR_WIDTH, cellGap },
    measuredPx,
    fontSize,
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  );
}

/**
 * The left column's cell: the chrome's font size, whatever the panes' text is
 * drawn at and the grid is fitted to.
 */
export const selectColumnCell = createMemoizedSelector(cellInputs, (context: AppMachineContext) => {
  const { cellWidth, cellGap } = cellAt(context, measuredFontPx(context), context.baseFontSize);
  return { fontSize: context.baseFontSize, cellWidth, cellGap };
});

/**
 * The dock's cell grid and font: the sidebar font (`smallFontSize`) with the
 * cell width the pane grid's advance
 * scales to. The right column is drawn and its tmux pane sized in these cells.
 */
export const selectSidebarCellMetrics = createMemoizedSelector(
  cellInputs,
  (context: AppMachineContext) => {
    const fontSize = smallFontSize(context.baseFontSize);
    const { cellWidth, cellGap } = cellAt(context, measuredFontPx(context), fontSize);
    // Rows scale with the font too; whole pixels keep the grid crisp.
    return { fontSize, cellWidth, cellGap, lineHeight: rowHeightAt(fontSize) };
  },
);

/** The phone's dock runs in the chrome's small type, whatever the terminal's cell shrank to. */
export const PHONE_DOCK_FONT_PX = 12;

/**
 * The cell the phone's bottom view draws the dock in (App.tsx): the chrome's
 * small font, derived from the measured cell the way the sidebar's is — the
 * measured cell on a phone is the one cut to fit 80 columns, at its own
 * font size, so the advance is scaled from that size rather than the chrome's.
 */
export const selectPhoneDockCellMetrics = createMemoizedSelector(
  (context: AppMachineContext) => [context.measuredCell, context.baseFontSize] as const,
  (context: AppMachineContext) => {
    const { charWidth, cellGap, gridFontSize } = context.measuredCell;
    const metrics = sidebarCellMetrics(
      { charWidth: charWidth || DEFAULT_CHAR_WIDTH, cellGap },
      gridFontSize ?? context.baseFontSize,
      PHONE_DOCK_FONT_PX,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    );
    return {
      fontSize: PHONE_DOCK_FONT_PX,
      cellWidth: metrics.cellWidth,
      cellGap: metrics.cellGap,
      lineHeight: rowHeightAt(PHONE_DOCK_FONT_PX),
    };
  },
);

/** The phone's browser-side zoom: the terminal's scale, 1 at its own size (the `phone` slice). */
export function selectPhoneZoom(context: AppMachineContext): number {
  return context.phoneZoom;
}

/** Whether the phone's terminal is zoomed past its own size, and so panned by a finger. */
export function selectPhoneZoomed(context: AppMachineContext): boolean {
  return context.phoneZoom > 1;
}

/** The bottom sheet's views, in order (the area `phone.bottom`). */
export function selectPhoneBottomViews(
  context: Pick<AppMachineContext, 'uiLayout'>,
): readonly PhoneView[] {
  return phoneBottomViews(context.uiLayout);
}

/** The view in front of the phone's bottom sheet: the one picked, else the first; null for an empty sheet. */
export function selectPhoneBottomView(
  context: Pick<AppMachineContext, 'uiLayout' | 'phoneBottomView'>,
): PhoneView | null {
  return shownPhoneView(selectPhoneBottomViews(context), context.phoneBottomView);
}

/**
 * The size the dock's pane should have, or null before there is room to
 * measure. On a phone it is the bottom view the dock is drawn in. Beside the
 * desktop's grid it is rows only (the column's width is the user's, dragged):
 * the column runs the app body's height in the sidebar font's shorter rows,
 * so it holds more of them than the pane grid.
 */
export function selectDockSize(
  context: AppMachineContext,
): { cols: number | null; rows: number } | null {
  if (context.phoneLayout) return context.phoneDockView;
  if (context.containerHeight <= 0) return null;
  return {
    cols: null,
    rows: Math.max(
      1,
      Math.floor(context.containerHeight / selectSidebarCellMetrics(context).lineHeight),
    ),
  };
}

export const selectCharSize = createMemoizedSelector(
  (context: AppMachineContext) => ({
    charWidth: context.charWidth,
    charHeight: context.charHeight,
  }),
  (context: AppMachineContext) => ({
    charWidth: context.charWidth,
    charHeight: context.charHeight,
  }),
);

/** The phone layout (infra/dom/phoneLayout.ts). */
export function selectPhoneLayout(context: AppMachineContext): boolean {
  return context.phoneLayout;
}

/** The phone layout held sideways. */
export function selectPhoneLandscape(context: AppMachineContext): boolean {
  return context.phoneLandscape;
}

/**
 * The phone's grid size (cols and rows): 80 x 24 at the default text size
 * (landscape, and the fallback before portrait rows are measured), fitting
 * fewer cells as the terminal text size grows.
 */
export const selectPhoneGridSize = createMemoizedSelector(
  (context: AppMachineContext) => [context.baseFontSize, context.terminalFontOffset] as const,
  (context: AppMachineContext) =>
    phoneGridSize(terminalFontSize(context.baseFontSize, context.terminalFontOffset)),
);

/**
 * The rows the phone draws its terminal box at. Held sideways, the grid the
 * cell is cut for. Upright, the rows tmux gave the tab, which a fixed
 * `@tmuxy-size` or a smaller client can hold under the ones asked for: the
 * status line and the keys then follow the last row and the bottom sheet takes
 * the rest. Never more than asked for, so the sheet keeps its room.
 */
export function selectPhoneRows(context: AppMachineContext): number {
  if (context.phoneLandscape) return selectPhoneGridSize(context).rows;
  const { rows } = gridExtent(context.panes, context.activeWindowId, {
    cols: context.totalWidth,
    rows: context.totalHeight,
  });
  return rows > 0 ? Math.min(rows, context.targetRows) : context.targetRows;
}

/**
 * The pane grid's own type when it is not the root's: on a phone, the font
 * size and row height that fit 80 columns across; under a `@tmuxy-size` other
 * than `smallest`, the ones that fit the window tmux was given; otherwise the
 * row alone, when the terminal text's size gives one that is not the chrome's.
 */
export const selectGridType = createMemoizedSelector(
  (context: AppMachineContext) => ({
    fontSize: context.gridFontSize,
    rowHeight: context.charHeight,
  }),
  (context: AppMachineContext): GridType | null =>
    context.gridFontSize === null && context.charHeight === CHAR_HEIGHT
      ? null
      : { fontSize: context.gridFontSize, rowHeight: context.charHeight },
);

/** The pane grid's cell and the font it is drawn in, as a mirror scales them (domain/paneMirror.ts). */
export const selectGridCellFont = createMemoizedSelector(
  (context: AppMachineContext) => [
    context.charWidth,
    context.charHeight,
    context.cellGap,
    context.gridFontSize ?? measuredFontPx(context),
  ],
  (context: AppMachineContext) => ({
    charWidth: context.charWidth,
    charHeight: context.charHeight,
    cellGap: context.cellGap,
    fontSize: context.gridFontSize ?? measuredFontPx(context),
  }),
);

/**
 * The cell grid published to CSS: `--cell-w` / `--cell-gap` on the app root.
 * See infra/dom/cellMetrics.ts.
 */
export const selectCellMetrics = createMemoizedSelector(
  (context: AppMachineContext) => ({
    cellWidth: context.charWidth,
    cellGap: context.cellGap,
  }),
  (context: AppMachineContext) => ({
    cellWidth: context.charWidth,
    cellGap: context.cellGap,
  }),
);
