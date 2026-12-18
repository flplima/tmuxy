import { assign, sendTo } from 'xstate';
import type { Ctx, Enqueue, EnqueueAction } from '../../actionTypes';
import {
  type CopyModeState,
  type ScrollbackMode,
  firstUnloadedGap,
  getNeededChunk,
  rowCells,
  wordColumns,
  textWidth,
  shiftScrollbackRows,
  mergeScrollbackChunk,
} from '../../../../domain/copyMode';
import type { TmuxPane } from '../../../../domain/client';
import type { CellLine } from '../../../../domain/wireCells';
import type { PaneId } from '../../../../domain/ids';
import { TmuxOp } from '../../../../domain/commands';
import { runSearch } from '../../../../domain/copyModeSearch';
import { shiftPromptRows } from '../../../../domain/promptMarks';
import { COPY_FLASH_MS } from '../../../../infra/dom/copyFlash';

export function fetchNeededChunk(
  enqueue: Enqueue,
  context: Ctx,
  paneId: PaneId,
  updated: CopyModeState,
): void {
  const needed = getNeededChunk(
    updated.scrollTop,
    updated.height,
    updated.loadedRanges,
    updated.historySize,
    updated.totalLines,
  );
  if (!needed || updated.loading) return;
  enqueue(
    assign({
      copyModeStates: { ...context.copyModeStates, [paneId]: { ...updated, loading: true } },
    }),
  );
  enqueue(
    sendTo('tmux', {
      type: 'FETCH_SCROLLBACK_CELLS' as const,
      paneId,
      start: needed.start,
      end: needed.end,
    }),
  );
}

/**
 * The word under `(absoluteRow, col)` as a selection — the word cells
 * (`wordColumns`) around it, or every non-space cell with `broad` — or null while the
 * row is not loaded. On a cell with no word the selection is that one cell.
 */
export function selectWordAt(
  state: CopyModeState,
  absoluteRow: number,
  col: number,
  broad: boolean,
): Pick<CopyModeState, 'selectionMode' | 'selectionAnchor' | 'cursorRow' | 'cursorCol'> | null {
  const line = state.lines.get(absoluteRow);
  if (!line) return null;

  const cells = rowCells(line);
  const words = wordColumns(line);
  let wordStart = col;
  let wordEnd = col;

  const isWord = broad
    ? (i: number) => i >= 0 && i < cells.length && cells[i] !== ' '
    : (i: number) => i >= 0 && i < cells.length && words[i];
  if (isWord(col)) {
    while (wordStart > 0 && isWord(wordStart - 1)) wordStart--;
    while (wordEnd < cells.length - 1 && isWord(wordEnd + 1)) wordEnd++;
  }

  return {
    selectionMode: 'char',
    selectionAnchor: { row: absoluteRow, col: wordStart },
    cursorRow: absoluteRow,
    cursorCol: wordEnd,
  };
}

export function selectEveryRow(state: CopyModeState): CopyModeState {
  return {
    ...state,
    selectionMode: 'line',
    selectionAnchor: { row: 0, col: 0 },
    cursorRow: Math.max(0, state.totalLines - 1),
    cursorCol: Math.max(0, state.width - 1),
  };
}

/**
 * The per-pane scrollback record both views share, seeded with the rows
 * already on screen. `tmuxSeen` marks a copy mode tmux entered on its own.
 */
export function buildScrollbackState(
  pane: TmuxPane,
  mode: ScrollbackMode,
  options: { scrollLines?: number; nativeScrollTop?: number; pageUp?: boolean; tmuxSeen?: boolean },
): CopyModeState {
  const historySize = pane.historySize ?? 0;
  const totalLines = historySize + pane.height;
  const bottom = Math.max(0, totalLines - pane.height);

  const lines = new Map<number, CellLine>();
  for (let i = 0; i < pane.content.length; i++) {
    lines.set(historySize + i, pane.content[i]);
  }

  const loadedRanges: Array<[number, number]> =
    pane.content.length > 0 ? [[historySize, historySize + pane.content.length - 1]] : [];

  let scrollTop = bottom;
  if (options.nativeScrollTop !== undefined) {
    scrollTop = Math.max(0, Math.min(options.nativeScrollTop, bottom));
  } else if (options.scrollLines) {
    scrollTop = Math.max(0, bottom + options.scrollLines);
  } else if (options.pageUp) {
    scrollTop = Math.max(0, bottom - pane.height);
  }

  // tmux's page-up takes the cursor up with the view, to the same spot on the screen.
  const initRow = historySize + pane.cursorY - (options.pageUp ? bottom - scrollTop : 0);
  const initWidth = textWidth(lines.get(initRow));
  const initCol = initWidth > 0 ? Math.min(pane.cursorX, initWidth - 1) : 0;

  return {
    mode,
    lines,
    totalLines,
    historySize,
    loadedRanges,
    loading: true,
    width: pane.width,
    height: pane.height,
    cursorRow: initRow,
    cursorCol: initCol,
    selectionMode: null,
    selectionAnchor: null,
    scrollTop,
    ...(options.tmuxSeen ? { tmuxSeen: true } : {}),
  };
}

/** The history a view just opened asks for first: what a first wheel scroll shows. */
export const FIRST_HISTORY_ROWS = 500;

/** Each later fetch of older history, newest first, until the oldest row is in. */
export const HISTORY_CHUNK_ROWS = 2000;

/**
 * The fetch that backs a view just opened on `record`: the newest
 * {@link FIRST_HISTORY_ROWS} rows of history and the screen, so the first
 * scroll shows rows at once even over a long history; the answer then asks
 * for the rest, older and older ({@link HISTORY_CHUNK_ROWS} at a time),
 * while the view is already usable (`mergeScrollbackResponse`).
 */
export function fetchHistory(enqueue: EnqueueAction, paneId: PaneId, record: CopyModeState): void {
  enqueue(
    sendTo('tmux', {
      type: 'FETCH_SCROLLBACK_CELLS' as const,
      paneId,
      start: -Math.min(record.historySize, FIRST_HISTORY_ROWS),
      end: record.height - 1,
    }),
  );
  // The shell's prompt rows, for the marks beside them and the jump between
  // them: a view opened by that jump already has them.
  if (!record.promptRows) {
    enqueue(sendTo('tmux', { type: 'FETCH_PROMPT_MARKS' as const, paneId }));
  }
}

/**
 * Leave copy mode the way a copy does. tmux leaves its mode at once, as its
 * `copy-pipe-and-cancel` would; the client's view stays just long enough for
 * the copied text to blink where it is (`copiedAt`, drawn by the scrollback),
 * then COPY_MODE_COPIED_EXIT closes it.
 */
export function leaveAfterCopy(enqueue: Enqueue, context: Ctx, paneId: PaneId): void {
  const copyState = context.copyModeStates[paneId];
  if (!copyState) return;
  const copiedAt = Date.now();
  enqueue(
    assign({
      copyModeStates: { ...context.copyModeStates, [paneId]: { ...copyState, copiedAt } },
      copyModeExitedAt: { ...context.copyModeExitedAt, [paneId]: copiedAt },
    }),
  );
  enqueue(
    sendTo('tmux', {
      type: 'SEND_OP' as const,
      op: TmuxOp.CancelCopyMode({ paneId: paneId }),
    }),
  );
  enqueue.raise(
    { type: 'COPY_MODE_COPIED_EXIT' as const, paneId, copiedAt },
    { delay: COPY_FLASH_MS },
  );
}

export const COPY_MODE_REENTRY_COOLDOWN = 2000;

/** What a pane snapshot says about the copy-mode record the client holds for it. */
export type PaneModeReconciliation = 'enter' | 'confirm' | 'leave' | 'none';

export function reconcilePaneMode(
  prevPane: Pick<TmuxPane, 'inMode'> | undefined,
  newPane: Pick<TmuxPane, 'tmuxId' | 'inMode'>,
  record: Pick<CopyModeState, 'copiedAt' | 'tmuxSeen'> | undefined,
  options: { now: number; exitedAt: number | undefined },
): PaneModeReconciliation {
  if (newPane.inMode) {
    if (record) return record.tmuxSeen ? 'none' : 'confirm';
    if (prevPane?.inMode) return 'none';
    const exitTime = options.exitedAt;
    if (exitTime !== undefined && options.now - exitTime < COPY_MODE_REENTRY_COOLDOWN) {
      return 'none';
    }
    return 'enter';
  }
  if (record && record.tmuxSeen && prevPane?.inMode && !record.copiedAt) return 'leave';
  return 'none';
}

/** Asks for the rows of `gap` (absolute), marking the record as loading. */
export function requestGap(
  enqueue: EnqueueAction,
  record: CopyModeState,
  paneId: PaneId,
  gap: [number, number],
): void {
  record.loading = true;
  enqueue(
    sendTo('tmux', {
      type: 'FETCH_SCROLLBACK_CELLS' as const,
      paneId,
      start: gap[0] - record.historySize,
      end: gap[1] - record.historySize,
    }),
  );
}

/**
 * A search waiting for the whole history: asks for the next gap, or runs once
 * there is none. Returns the gap it asked for.
 */
function continueSearch(
  updated: CopyModeState,
  paneId: PaneId,
  enqueue: EnqueueAction,
): [number, number] | null {
  const pending = updated.search?.pending;
  if (!pending) return null;
  const gap = firstUnloadedGap(updated.loadedRanges, updated.totalLines);
  if (gap) {
    requestGap(enqueue, updated, paneId, gap);
    return gap;
  }
  Object.assign(updated, runSearch(updated, pending));
  return null;
}

/** The selections a finger's hold asked for before any row was there to select. */
function applyPendingSelections(
  updated: CopyModeState,
  existing: CopyModeState,
  historySize: number,
): void {
  if (existing.pendingSelection) {
    const ps = existing.pendingSelection;
    const absoluteRow = historySize + ps.row;
    updated.selectionMode = ps.mode;
    updated.selectionAnchor = { row: absoluteRow, col: ps.col };
    updated.cursorRow = absoluteRow;
    updated.cursorCol = ps.col;
    updated.pendingSelection = undefined;
  }

  if (existing.pendingWordSelection) {
    const pw = existing.pendingWordSelection;
    const word = selectWordAt(updated, historySize + pw.row, pw.col, pw.broad === true);
    if (word) {
      Object.assign(updated, word);
      updated.pendingWordSelection = undefined;
    }
  }
}

/** A pending select-all: lays the selection over what is loaded, and asks for the next gap. */
function continueSelectAll(
  updated: CopyModeState,
  existing: CopyModeState,
  paneId: PaneId,
  enqueue: EnqueueAction,
): void {
  if (!existing.pendingSelectAll) return;
  const gap = firstUnloadedGap(updated.loadedRanges, updated.totalLines);
  Object.assign(updated, selectEveryRow(updated));
  updated.pendingSelectAll = gap ? true : undefined;
  if (gap) requestGap(enqueue, updated, paneId, gap);
}

/**
 * Merge a fetched chunk into the record, and ask for what is still missing:
 * the history above it, or the gaps a pending select-all needs.
 */
export function applyScrollbackChunk(
  existing: CopyModeState,
  event: {
    paneId: PaneId;
    start: number;
    end: number;
    cells: CellLine[];
    historySize: number;
    width: number;
  },
  enqueue: EnqueueAction,
): CopyModeState {
  const histDiff = event.historySize - existing.historySize;
  const shifted = shiftScrollbackRows(existing.lines, existing.loadedRanges, histDiff);

  const { lines, loadedRanges } = mergeScrollbackChunk(
    shifted.lines,
    shifted.loadedRanges,
    event.cells,
    event.historySize,
    event.start,
    event.end,
  );

  const totalLines = event.historySize + existing.height;

  const updated: CopyModeState = {
    ...existing,
    lines,
    loadedRanges,
    totalLines,
    historySize: event.historySize,
    width: event.width,
    loading: false,
    scrollTop:
      histDiff !== 0
        ? Math.max(0, Math.min(existing.scrollTop + histDiff, totalLines - existing.height))
        : existing.scrollTop,
    cursorRow:
      histDiff !== 0
        ? Math.max(0, Math.min(existing.cursorRow + histDiff, totalLines - 1))
        : existing.cursorRow,
    ...(existing.search?.match && histDiff !== 0
      ? {
          search: {
            ...existing.search,
            match: { ...existing.search.match, row: existing.search.match.row + histDiff },
          },
        }
      : {}),
    ...(existing.promptRows && histDiff !== 0
      ? { promptRows: shiftPromptRows(existing.promptRows, histDiff) }
      : {}),
  };

  applyPendingSelections(updated, existing, event.historySize);

  const topRow = loadedRanges.length > 0 ? loadedRanges[0][0] : totalLines;
  continueSelectAll(updated, existing, event.paneId, enqueue);

  const searchGap = continueSearch(updated, event.paneId, enqueue);

  // The older history, the next chunk above what is in: newest first, so
  // the rows nearest the screen arrive before the oldest.
  if (!existing.pendingSelectAll && !searchGap && topRow > 0) {
    updated.loading = true;
    enqueue(
      sendTo('tmux', {
        type: 'FETCH_SCROLLBACK_CELLS' as const,
        paneId: event.paneId,
        start: Math.max(-event.historySize, topRow - HISTORY_CHUNK_ROWS - event.historySize),
        end: topRow - event.historySize - 1,
      }),
    );
  }

  return updated;
}
