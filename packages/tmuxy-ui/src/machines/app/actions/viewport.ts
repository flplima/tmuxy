import { assign, raise, sendTo } from 'xstate';
import { act, assignCtx, type Ctx, type EnqueueAction } from '../actionTypes';
import { clampPhonePortraitRows, phoneGridSize } from '../../../infra/dom/phoneLayout';
import { terminalFontSize } from '../../../infra/fontSizeManager';
import { fittedGridCell, releaseKeyboard } from '../helpers';
import { selectSidebarFocusable } from '../../selectors/panesAndSidebars';
import { gridExtent } from '../../../domain/paneGeometry';
import { paddingRoom, slackCells } from '../../../domain/paneSlack';
import { selectPanePadding, selectPaddingTakesCells } from '../../selectors/layout';
import { fixedGridSize } from '../../../domain/gridFit';
import { cellSizeClaim, formatCellPx } from '../../../domain/cellSize';
import { TmuxOp } from '../../../domain/commands';

/**
 * The cells the theme's inner pane padding takes off the size asked for: the
 * room the window's panes need for it (domain/paneSlack.ts). A phone keeps
 * its 80 × 24 and gives up none: its cell is cut from what the room leaves,
 * so the room goes to the size actor instead.
 */
function paddingReserve(
  context: Pick<
    Ctx,
    | 'panes'
    | 'windows'
    | 'activeWindowId'
    | 'charWidth'
    | 'charHeight'
    | 'panePadding'
    | 'phoneLayout'
    | 'sizePolicy'
  >,
  enqueue: EnqueueAction,
): { cols: number; rows: number } {
  const windowPanes = context.panes.filter((p) => p.windowId === context.activeWindowId);
  const tree = context.windows.find((w) => w.id === context.activeWindowId)?.paneTree ?? null;
  const room = paddingRoom(windowPanes, tree, selectPanePadding(context));
  if (context.phoneLayout) enqueue(sendTo('size', { type: 'SET_GRID_ROOM' as const, ...room }));
  return selectPaddingTakesCells(context)
    ? slackCells(room, context.charWidth, context.charHeight)
    : { cols: 0, rows: 0 };
}

/**
 * Bring tmux's window to `target`, the size this client asks for: report it
 * when the grid it draws differs, and otherwise, once the layout is
 * `settled`, open the animation gate (an idle session may send no further
 * update to open it). The one place both the viewport's change and a model
 * update decide whether to resize.
 *
 * A theme's inner pane padding takes its cells off `target`: the room the
 * window's panes need for it (domain/paneSlack.ts), so a split that adds a
 * pane across asks for fewer columns on the next update.
 *
 * A size is reported once: the backend keeps it, and the grid of a session
 * another client holds smaller differs on every update for as long as that
 * client stays. A report that failed on its way is owed again
 * (`viewport_sizeUnreported`).
 */
export function syncClientSize(
  context: Pick<
    Ctx,
    | 'connected'
    | 'panes'
    | 'windows'
    | 'activeWindowId'
    | 'totalWidth'
    | 'totalHeight'
    | 'enableAnimations'
    | 'reportedSize'
    | 'sizeOwed'
    | 'charWidth'
    | 'charHeight'
    | 'panePadding'
    | 'phoneLayout'
    | 'sizePolicy'
  >,
  enqueue: EnqueueAction,
  asked: { cols: number; rows: number },
  settled: boolean,
): void {
  const grid = gridExtent(context.panes, context.activeWindowId, {
    cols: context.totalWidth,
    rows: context.totalHeight,
  });
  if (grid.cols <= 0) return;
  const reserve = paddingReserve(context, enqueue);
  const target = {
    cols: Math.max(1, asked.cols - reserve.cols),
    rows: Math.max(1, asked.rows - reserve.rows),
  };
  const differs = target.cols !== grid.cols || target.rows !== grid.rows;
  if (context.connected && (differs || context.sizeOwed)) {
    // An owed size goes even if reported before: this connection has not heard it.
    const reported = context.reportedSize;
    const again = reported?.cols === target.cols && reported.rows === target.rows;
    if (again && !context.sizeOwed) return;
    enqueue(assign({ reportedSize: target, sizeOwed: false }));
    enqueue(sendTo('tmux', { type: 'SET_CLIENT_SIZE' as const, ...target }));
  } else if (!context.enableAnimations && settled) {
    enqueue(raise({ type: 'ANIMATIONS_SETTLED' as const }));
  }
}

/**
 * Fetch the state, at the size asked for: the backend also takes that size as
 * this client's. Under a theme's padding it goes with no size (0×0) instead,
 * since the cells the padding takes depend on the window's panes and so on
 * that state; the first state then reports the size once, padding included
 * (`sizeOwed`), rather than tmux taking it without the padding and then with.
 * Returns whether a size is owed.
 */
export function fetchState(
  context: Pick<Ctx, 'panePadding' | 'phoneLayout' | 'sizePolicy'>,
  enqueue: EnqueueAction,
  asked: { cols: number; rows: number },
): boolean {
  const sizeOwed = selectPaddingTakesCells(context);
  const size = sizeOwed ? { cols: 0, rows: 0 } : asked;
  enqueue(assign({ sizeOwed }));
  enqueue(sendTo('tmux', { type: 'FETCH_INITIAL_STATE' as const, ...size }));
  return sizeOwed;
}

/**
 * The grid this client asks tmux for: a phone's, or a fixed `@tmuxy-size`,
 * which every client asks for whatever its container measures (the grid
 * keeps its cols/rows and the cell is fitted to it instead,
 * domain/gridFit.ts); else the `measured` one.
 */
function askedSize(
  context: Pick<
    Ctx,
    'phoneLayout' | 'phoneLandscape' | 'sizePolicy' | 'baseFontSize' | 'terminalFontOffset'
  >,
  measured: { cols: number; rows: number },
): { cols: number; rows: number } {
  if (context.phoneLayout) {
    const grid = phoneGridSize(terminalFontSize(context.baseFontSize, context.terminalFontOffset));
    if (context.phoneLandscape) return grid;
    return {
      cols: grid.cols,
      rows: clampPhonePortraitRows(measured.rows > 0 ? measured.rows : grid.rows),
    };
  }
  return fixedGridSize(context.sizePolicy) ?? { cols: measured.cols, rows: measured.rows };
}

/**
 * Tell programs in panes this client's cell size (`@tmuxy-cell-px`) when the
 * rule in `cellSizeClaim` says so: once a connection has a state, if the
 * option is unset or differs, and then each time this client's own cell
 * changes. The cell is the grid's, the one pixel mouse reports count in.
 */
function announceCellSize(
  context: Pick<
    Ctx,
    'connected' | 'panes' | 'charWidth' | 'charHeight' | 'cellPx' | 'cellPxClaimed'
  >,
  enqueue: EnqueueAction,
): void {
  if (!context.connected || context.panes.length === 0) return;
  const own = formatCellPx(context.charWidth, context.charHeight);
  const { write, claimed } = cellSizeClaim(own, context.cellPx, context.cellPxClaimed);
  if (claimed !== context.cellPxClaimed) enqueue(assign({ cellPxClaimed: claimed }));
  if (write) {
    enqueue(
      sendTo('tmux', { type: 'SEND_OP' as const, op: TmuxOp.AnnounceCellSize({ size: own }) }),
    );
  }
}

export const viewportActions = {
  viewport_announceCellSize: act(({ context, enqueue }) => announceCellSize(context, enqueue)),

  viewport_unclaimCellSize: assignCtx({ cellPxClaimed: null }),

  viewport_setCharSize: assignCtx(({ context, event }) => {
    if (event.type !== 'SET_CHAR_SIZE') return {};
    const measuredCell = {
      charWidth: event.charWidth,
      charHeight: event.charHeight,
      cellGap: event.cellGap,
      gridFontSize: event.gridFontSize ?? null,
    };
    return { measuredCell, ...fittedGridCell({ ...context, measuredCell }) };
  }),

  /** The grid's cell, fitted again: the size policy or the window's size changed. */
  viewport_refitGrid: assignCtx(({ context }) => fittedGridCell(context)),

  viewport_setPhoneLayout: act(({ context, event, enqueue }) => {
    if (event.type !== 'SET_PHONE_LAYOUT') return;
    const phoneLayout = event.phone;
    const phoneLandscape = event.phone && event.landscape;
    enqueue(assign({ phoneLayout, phoneLandscape }));
    const owner = context.keyboardOwner.kind;
    if (
      (owner === 'left' || owner === 'right') &&
      !selectSidebarFocusable({ ...context, phoneLayout, phoneLandscape }, owner)
    ) {
      releaseKeyboard(enqueue, owner);
    }
  }),

  viewport_setTargetSize: act(({ event, context, enqueue }) => {
    if (event.type !== 'SET_TARGET_SIZE') return;
    const { cols, rows } = askedSize(context, event);
    // Asked for again (a new connection, another size policy): whatever was
    // reported before is not what this backend holds.
    const reportedSize = event.resend ? null : context.reportedSize;
    enqueue(assign({ targetCols: cols, targetRows: rows, viewportMeasured: true, reportedSize }));
    enqueue.raise({ type: 'SYNC_DOCK_SIZE' as const });
    const sizeOwed =
      context.connected && context.panes.length === 0
        ? fetchState(context, enqueue, { cols, rows })
        : context.sizeOwed;
    syncClientSize(
      { ...context, reportedSize, sizeOwed },
      enqueue,
      { cols, rows },
      context.lastUpdateQuiet,
    );
  }),

  /**
   * While the first connection is made, the size goes out as it is measured:
   * the in-browser guest attaches its tmux client at it, long after the
   * page measured itself. The transport hands it only to a driver
   * that `takesSizeWhileConnecting`; a server hears it with the first fetch.
   */
  viewport_reportWhileConnecting: act(({ context, event, enqueue }) => {
    if (event.type !== 'SET_TARGET_SIZE') return;
    enqueue(sendTo('tmux', { type: 'SET_CLIENT_SIZE' as const, ...askedSize(context, event) }));
  }),

  // The report is forgotten, so the next model update that still differs
  // from the target sends it again; a newer report in between stands.
  viewport_sizeUnreported: assignCtx(({ context, event }) =>
    event.type === 'CLIENT_SIZE_UNREPORTED' &&
    context.reportedSize?.cols === event.cols &&
    context.reportedSize.rows === event.rows
      ? { reportedSize: null }
      : {},
  ),

  viewport_setContainerSize: assignCtx(({ context, event }) => {
    if (event.type !== 'SET_CONTAINER_SIZE') return {};
    const container = { containerWidth: event.width, containerHeight: event.height };
    return { ...container, ...fittedGridCell({ ...context, ...container }) };
  }),

  /** The theme's padding changed: the window is asked for the room it now needs. */
  viewport_setPanePadding: act(({ context, event, enqueue }) => {
    if (event.type !== 'SET_PANE_PADDING' || event.padding === context.panePadding) return;
    enqueue(assign({ panePadding: event.padding }));
    syncClientSize(
      { ...context, panePadding: event.padding },
      enqueue,
      { cols: context.targetCols, rows: context.targetRows },
      false,
    );
  }),

  viewport_setBodySize: assignCtx(({ event }) =>
    event.type === 'SET_BODY_SIZE' ? { bodyWidth: event.width } : {},
  ),

  viewport_observeContainer: act(({ event, enqueue }) => {
    if (event.type !== 'OBSERVE_CONTAINER') return;
    enqueue(sendTo('size', { type: 'OBSERVE_CONTAINER' as const, element: event.element }));
  }),
};
