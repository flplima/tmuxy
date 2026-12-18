import { assign, sendTo } from 'xstate';
import { act, assignCtx, type Ctx, type Enqueue } from '../actionTypes';
import {
  type CopyModeState,
  clampColToLine,
  isWrappedRow,
  extractSelectedText,
  toAbsoluteRow,
} from '../../../domain/copyMode';
import { handleCopyModeKey } from '../../../domain/copyModeKeys';
import { beginSearch, handleSearchKey, type SearchKeyResult } from '../../../domain/copyModeSearch';
import { selectPaneTakesCopyMode } from '../../selectors/panesAndSidebars';
import { selectKeyFocusPane, selectKeyTarget } from '../../selectors/keyboard';
import { copyAndSay } from '../../../infra/clipboard';
import { TmuxOp } from '../../../domain/commands';
import type { PaneId } from '../../../domain/ids';
import {
  applyScrollbackChunk,
  buildScrollbackState,
  fetchHistory,
  fetchNeededChunk,
  leaveAfterCopy,
  requestGap,
  selectEveryRow,
  selectWordAt,
} from './copyMode/scrollback';
import { promptMarkActions } from './copyMode/promptMarks';
import { looksEmpty } from '../../../domain/emptyPrompt';

/** A search key: open, edit or close the prompt, or run a search (loading the history it needs first). */
function applySearchKey(
  enqueue: Enqueue,
  context: Ctx,
  paneId: PaneId,
  copyState: CopyModeState,
  { search, run }: SearchKeyResult,
): void {
  let next: CopyModeState = { ...copyState, search };
  if (run) {
    const begun = beginSearch(next, run);
    next = begun.state;
    if (begun.gap) requestGap(enqueue, next, paneId, begun.gap);
  }
  enqueue(assign({ copyModeStates: { ...context.copyModeStates, [paneId]: next } }));
  if (run) fetchNeededChunk(enqueue, context, paneId, next);
}

export const copyModeActions = {
  ...promptMarkActions,
  /**
   * Open tmux's copy mode: the pane really enters `in_mode`, so the client can
   * draw its cursor and run vi motions against a viewport tmux agrees is
   * frozen. Reached by `prefix [`, a CLI `copy-mode`, or the reconciliation
   * noticing tmux entered it on its own.
   */
  copyMode_enter: act(({ event, context, enqueue }) => {
    if (event.type !== 'ENTER_COPY_MODE') return;
    const pane = context.panes.find((p) => p.tmuxId === event.paneId);
    if (!pane || !selectPaneTakesCopyMode(context, event.paneId)) return;
    const record = buildScrollbackState(pane, 'copy', event);

    enqueue(
      assign({
        copyModeStates: { ...context.copyModeStates, [event.paneId]: record },
      }),
    );

    enqueue(
      sendTo('tmux', {
        type: 'SEND_OP' as const,
        op: TmuxOp.EnterCopyMode({
          paneId: event.paneId,
          ...(event.pageUp ? { pageUp: true } : {}),
        }),
      }),
    );

    fetchHistory(enqueue, event.paneId, record);
  }),

  /**
   * Open the native-like scrollback view. Same record, same fetch — and
   * deliberately no `copy-mode -t`: the pane keeps running, tmux never reports
   * `in_mode`, and nothing about the application's own screen changes.
   */
  copyMode_enterScroll: act(({ event, context, enqueue }) => {
    if (event.type !== 'ENTER_SCROLL_MODE') return;

    const open = context.copyModeStates[event.paneId];
    if (open && open.mode === 'scroll') {
      const bottom = Math.max(0, open.totalLines - open.height);
      const scrollTop = Math.max(0, Math.min(bottom, open.scrollTop + (event.scrollLines ?? 0)));
      if (scrollTop !== open.scrollTop) {
        enqueue(
          assign({
            copyModeStates: {
              ...context.copyModeStates,
              [event.paneId]: { ...open, scrollTop },
            },
          }),
        );
      }
      return;
    }

    const pane = context.panes.find((p) => p.tmuxId === event.paneId);
    if (!pane) return;
    const record = buildScrollbackState(pane, 'scroll', event);

    enqueue(
      assign({
        copyModeStates: { ...context.copyModeStates, [event.paneId]: record },
      }),
    );

    fetchHistory(enqueue, event.paneId, record);
  }),

  /** Select the whole of a pane's scrollback (Cmd+A / Ctrl+Shift+A). */
  copyMode_selectAll: act(({ event, context, enqueue }) => {
    if (event.type !== 'SELECT_ALL_SCROLLBACK') return;

    const open = context.copyModeStates[event.paneId];
    if (open) {
      enqueue(
        assign({
          copyModeStates: {
            ...context.copyModeStates,
            [event.paneId]: selectEveryRow(open),
          },
        }),
      );
      return;
    }

    const pane = context.panes.find((p) => p.tmuxId === event.paneId);
    if (!pane || pane.alternateOn || pane.inMode) return;

    const record = buildScrollbackState(pane, 'scroll', {});

    enqueue(
      assign({
        copyModeStates: {
          ...context.copyModeStates,
          [event.paneId]: { ...selectEveryRow(record), pendingSelectAll: true },
        },
      }),
    );

    fetchHistory(enqueue, event.paneId, record);
  }),

  copyMode_exit: act(({ event, context, enqueue }) => {
    if (event.type !== 'EXIT_COPY_MODE') return;
    const newStates = { ...context.copyModeStates };
    delete newStates[event.paneId];
    enqueue(
      assign({
        copyModeStates: newStates,
        copyModeExitedAt: { ...context.copyModeExitedAt, [event.paneId]: Date.now() },
      }),
    );

    enqueue(
      sendTo('tmux', {
        type: 'SEND_OP' as const,
        op: TmuxOp.CancelCopyMode({ paneId: event.paneId }),
      }),
    );
  }),

  copyMode_exitScroll: assignCtx(({ context, event }) => {
    if (event.type !== 'EXIT_SCROLL_MODE') return {};
    if (!context.copyModeStates[event.paneId]) return {};
    const newStates = { ...context.copyModeStates };
    delete newStates[event.paneId];
    return { copyModeStates: newStates };
  }),

  copyMode_chunkLoaded: act(({ event, context, enqueue }) => {
    if (event.type !== 'COPY_MODE_CHUNK_LOADED') return;
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return;
    const updated = applyScrollbackChunk(existing, event, enqueue);
    enqueue(assign({ copyModeStates: { ...context.copyModeStates, [event.paneId]: updated } }));
  }),

  /**
   * A chunk that never arrived: the record stops waiting for it, so the next
   * scroll asks again (`fetchNeededChunk`) instead of showing placeholders
   * until copy mode is left and re-entered.
   */
  copyMode_chunkFailed: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_CHUNK_FAILED') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing || !existing.loading) return {};
    return {
      copyModeStates: {
        ...context.copyModeStates,
        [event.paneId]: {
          ...existing,
          loading: false,
          search: existing.search && { ...existing.search, pending: undefined },
        },
      },
    };
  }),

  /** The "not found" notice has been up long enough. */
  copyMode_searchNoticeClear: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_SEARCH_NOTICE_CLEAR') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing?.search?.notFound) return {};
    return {
      copyModeStates: {
        ...context.copyModeStates,
        [event.paneId]: { ...existing, search: { ...existing.search, notFound: false } },
      },
    };
  }),

  copyMode_cursorMove: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_CURSOR_MOVE') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return {};

    const rawRow = toAbsoluteRow(existing, event.row, event.relative === true);
    const absoluteRow = Math.max(0, Math.min(rawRow, existing.totalLines - 1));

    let scrollTop = existing.scrollTop;
    if (absoluteRow < scrollTop) {
      scrollTop = absoluteRow;
    } else if (absoluteRow >= scrollTop + existing.height) {
      scrollTop = absoluteRow - existing.height + 1;
    }
    scrollTop = Math.max(0, Math.min(scrollTop, existing.totalLines - existing.height));

    const updated: CopyModeState = {
      ...existing,
      cursorRow: absoluteRow,
      cursorCol: clampColToLine(existing, absoluteRow, event.col),
      scrollTop,
    };

    return { copyModeStates: { ...context.copyModeStates, [event.paneId]: updated } };
  }),

  copyMode_selectionStart: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_SELECTION_START') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return {};

    if (existing.totalLines === 0) {
      return {
        copyModeStates: {
          ...context.copyModeStates,
          [event.paneId]: {
            ...existing,
            pendingSelection: { mode: event.mode, row: event.row, col: event.col },
          },
        },
      };
    }

    const absoluteRow = toAbsoluteRow(existing, event.row);
    const clampedCol = clampColToLine(existing, absoluteRow, event.col);

    const updated: CopyModeState = {
      ...existing,
      selectionMode: event.mode,
      selectionAnchor: { row: absoluteRow, col: clampedCol },
      cursorRow: absoluteRow,
      cursorCol: clampedCol,
    };

    return { copyModeStates: { ...context.copyModeStates, [event.paneId]: updated } };
  }),

  copyMode_selectionClear: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_SELECTION_CLEAR') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return {};

    const updated: CopyModeState = {
      ...existing,
      selectionMode: null,
      selectionAnchor: null,
    };

    return { copyModeStates: { ...context.copyModeStates, [event.paneId]: updated } };
  }),

  copyMode_wordSelect: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_WORD_SELECT') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return {};

    const absoluteRow = toAbsoluteRow(existing, event.row);
    const word = selectWordAt(existing, absoluteRow, event.col, event.broad === true);
    // The row is not here yet (a hold that opened copy mode in the same
    // breath): the word is selected when its chunk lands.
    const updated: CopyModeState = word
      ? { ...existing, ...word }
      : {
          ...existing,
          pendingWordSelection: { row: event.row, col: event.col, broad: event.broad },
        };
    return { copyModeStates: { ...context.copyModeStates, [event.paneId]: updated } };
  }),

  copyMode_lineSelect: assignCtx(({ event, context }) => {
    if (event.type !== 'COPY_MODE_LINE_SELECT') return {};
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return {};

    const absoluteRow = toAbsoluteRow(existing, event.row);

    let startRow = absoluteRow;
    while (startRow > 0 && isWrappedRow(existing.lines.get(startRow - 1), existing.width)) {
      startRow--;
    }
    let endRow = absoluteRow;
    while (
      endRow < existing.totalLines - 1 &&
      isWrappedRow(existing.lines.get(endRow), existing.width)
    ) {
      endRow++;
    }

    return {
      copyModeStates: {
        ...context.copyModeStates,
        [event.paneId]: {
          ...existing,
          selectionMode: 'line' as const,
          selectionAnchor: { row: startRow, col: 0 },
          cursorRow: endRow,
          cursorCol: existing.width - 1,
        },
      },
    };
  }),

  copyMode_scroll: act(({ event, context, enqueue }) => {
    if (event.type !== 'COPY_MODE_SCROLL') return;
    const existing = context.copyModeStates[event.paneId];
    if (!existing) return;

    const maxScrollTop = existing.totalLines - existing.height;
    const scrollTop = Math.max(0, Math.min(maxScrollTop, event.scrollTop));

    if (
      maxScrollTop > 0 &&
      scrollTop >= maxScrollTop &&
      existing.scrollTop < maxScrollTop &&
      !existing.selectionMode &&
      !event.nativeSelection
    ) {
      enqueue.raise(
        existing.mode === 'scroll'
          ? { type: 'EXIT_SCROLL_MODE', paneId: event.paneId }
          : { type: 'EXIT_COPY_MODE', paneId: event.paneId },
      );
      return;
    }

    const updated: CopyModeState = {
      ...existing,
      scrollTop,
    };

    enqueue(
      assign({
        copyModeStates: { ...context.copyModeStates, [event.paneId]: updated },
      }),
    );
    fetchNeededChunk(enqueue, context, event.paneId, updated);
  }),

  copyMode_yank: act(({ event, context, enqueue }) => {
    if (event.type !== 'COPY_MODE_YANK') return;
    const copyState = context.copyModeStates[event.paneId];
    if (!copyState || !copyState.selectionMode || copyState.copiedAt) return;
    leaveAfterCopy(enqueue, context, event.paneId);
  }),

  /**
   * A drag in copy mode was released, or a phone's Copy tapped: copy what it
   * selected, say how much went, and leave, the way tmux's
   * `MouseDragEnd1Pane → copy-pipe-and-cancel` does. The copy runs inside the
   * release or the tap, the gesture a browser wants for it.
   */
  copyMode_mouseCopy: act(({ event, context, enqueue, self }) => {
    if (event.type !== 'COPY_MODE_MOUSE_COPY') return;
    const copyState = context.copyModeStates[event.paneId];
    if (!copyState || copyState.mode !== 'copy' || copyState.copiedAt) return;
    if (!copyState.selectionMode || !copyState.selectionAnchor) return;
    const text = extractSelectedText(copyState);
    if (text) {
      enqueue(
        () =>
          void copyAndSay(text, event.paneId, (notice) => self.send({ type: 'NOTIFY', ...notice })),
      );
    }
    leaveAfterCopy(enqueue, context, event.paneId);
  }),

  /** The copy flash is over: close the view, unless it is no longer that copy's. */
  copyMode_copiedExit: act(({ event, context, enqueue }) => {
    if (event.type !== 'COPY_MODE_COPIED_EXIT') return;
    const copyState = context.copyModeStates[event.paneId];
    if (!copyState || copyState.copiedAt !== event.copiedAt) return;
    const newStates = { ...context.copyModeStates };
    delete newStates[event.paneId];
    enqueue(assign({ copyModeStates: newStates }));
  }),

  copyMode_key: act(({ event, context, enqueue }) => {
    if (event.type !== 'COPY_MODE_KEY') return;
    const paneId = selectKeyFocusPane(context);
    if (!paneId) return;
    const copyState = context.copyModeStates[paneId];
    if (!copyState) return;

    const searchKey = handleSearchKey(event.key, event.ctrlKey, copyState);
    if (searchKey) {
      applySearchKey(enqueue, context, paneId, copyState, searchKey);
      return;
    }

    const result = handleCopyModeKey(event.key, event.ctrlKey, event.shiftKey, copyState);

    if (result.action === 'yank') {
      leaveAfterCopy(enqueue, context, paneId);
      return;
    }

    if (result.action === 'exit') {
      enqueue.raise({ type: 'EXIT_COPY_MODE', paneId });
      return;
    }

    if (Object.keys(result.state).length > 0) {
      const updated = { ...copyState, ...result.state } as CopyModeState;
      enqueue(
        assign({
          copyModeStates: { ...context.copyModeStates, [paneId]: updated },
        }),
      );
      fetchNeededChunk(enqueue, context, paneId, updated);
    }
  }),

  /**
   * Copy mode's copy, or with nothing to copy, Ctrl+C into the pane. At what
   * looks like an empty shell prompt that is the op tmux turns into EOF while
   * a shell is in front, which ends the shell, and with it the pane or the
   * tab (`domain/emptyPrompt.ts`).
   */
  copyMode_copySelection: act(({ context, event, enqueue }) => {
    if (event.type !== 'COPY_SELECTION') return;
    const paneId = selectKeyFocusPane(context);
    const copyState = paneId ? context.copyModeStates[paneId] : undefined;
    if (paneId && copyState) {
      enqueue.raise(
        copyState.selectionMode
          ? { type: 'COPY_MODE_YANK', paneId }
          : { type: 'EXIT_COPY_MODE', paneId },
      );
      return;
    }
    const target = selectKeyTarget(context);
    const pane = context.panes.find((p) => p.tmuxId === target);
    enqueue.raise({
      type: 'DISPATCH_OP',
      op:
        event.ctrlKey && pane && looksEmpty(context.paneLines[pane.tmuxId], pane)
          ? TmuxOp.InterruptOrEof({ paneId: pane.tmuxId })
          : TmuxOp.SendKeys({ target, keys: 'C-c' }),
    });
  }),
};
