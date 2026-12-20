import { useCallback, useRef, useState, useEffect } from 'react';
import type { AppMachineEvent } from '../../machines/types/events';
import { haptics } from '../../infra/haptics';
import { focusKeyboardInput } from '../../infra/dom/mobileKeyboard';
import {
  AUTO_SCROLL_INTERVAL_MS,
  AUTO_SCROLL_LINES,
  clampToGrid,
  clientToCell,
  DRAG_THROTTLE_MS,
  getGridRect,
  handlePaneWheel,
  HOVER_BUTTON,
  mouseOp,
  reportPosition,
  samePosition,
  type ReportPosition,
  type UsePaneMouseOptions,
} from './paneMouseHelpers';
import { dot, OWN_TOUCH, PANE_HEADER } from '../../infra/dom/terminalDom';
import { wholeCells } from '../../domain/cellGeometry';

/** Pane header controls and in-pane overlays (`data-own-touch`: Copy/Cancel, ask, offer) own their clicks. */
const isPaneControl = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  Boolean(target.closest(dot(PANE_HEADER)) || target.closest(OWN_TOUCH));

export function usePaneMouse(send: (event: AppMachineEvent) => void, options: UsePaneMouseOptions) {
  const {
    paneId,
    charWidth,
    charHeight,
    mouseAnyFlag,
    mouseAllFlag,
    mousePixelsFlag,
    announcedCell,
    alternateOn,
    inMode,
    scrollbackMode,
    paneWidth,
    contentRef,
    scrollRef,
    historySize,
    forwardScrollToParent,
  } = options;

  const scrollbackOpen = scrollbackMode !== null;
  // Only tmux's copy mode has a client-driven selection; everywhere else the
  // browser's own selection is the point.
  const copyModeActive = scrollbackMode === 'copy';

  const mouseButtonRef = useRef<number | null>(null);
  /** Read by a release outside the pane, which may come after the program stopped tracking. */
  const mouseAnyRef = useRef(mouseAnyFlag);
  useEffect(() => {
    mouseAnyRef.current = mouseAnyFlag;
  }, [mouseAnyFlag]);

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastCellRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingForSelectionRef = useRef(false);
  const lastDragTimeRef = useRef(0);
  const [selectionStart, setSelectionStart] = useState<{ x: number; y: number } | null>(null);

  /** The position of the last report sent: a hover in the same place is not sent again. */
  const lastReportAtRef = useRef<ReportPosition | null>(null);
  /** A motion report in pixels waiting for the next frame, and that frame. */
  const pendingMotionRef = useRef<{ button: number; at: ReportPosition } | null>(null);
  const motionFrameRef = useRef<number | null>(null);

  const autoScrollTimerRef = useRef<number | null>(null);
  const autoScrollColRef = useRef(0);
  const documentMouseUpRef = useRef<((e: MouseEvent) => void) | null>(null);
  useEffect(() => {
    const autoScrollTimer = autoScrollTimerRef;
    const documentMouseUp = documentMouseUpRef;
    const motionFrame = motionFrameRef;
    return () => {
      if (motionFrame.current !== null) {
        cancelAnimationFrame(motionFrame.current);
        motionFrame.current = null;
      }
      if (autoScrollTimer.current !== null) {
        clearInterval(autoScrollTimer.current);
        autoScrollTimer.current = null;
      }
      if (documentMouseUp.current) {
        document.removeEventListener('mouseup', documentMouseUp.current);
        documentMouseUp.current = null;
      }
    };
  }, []);

  if (!inMode && !copyModeActive && selectionStart) {
    setSelectionStart(null);
  }

  const detachDocumentMouseUp = useCallback(() => {
    if (documentMouseUpRef.current) {
      document.removeEventListener('mouseup', documentMouseUpRef.current);
      documentMouseUpRef.current = null;
    }
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollTimerRef.current !== null) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  }, []);

  const startAutoScroll = useCallback(
    (direction: -1 | 1, col: number) => {
      autoScrollColRef.current = col;
      if (autoScrollTimerRef.current !== null) return;
      autoScrollTimerRef.current = window.setInterval(() => {
        const targetRow =
          direction < 0 ? -AUTO_SCROLL_LINES : options.paneHeight + AUTO_SCROLL_LINES - 1;
        send({
          type: 'COPY_MODE_CURSOR_MOVE',
          paneId,
          row: targetRow,
          col: autoScrollColRef.current,
          relative: true,
        });
      }, AUTO_SCROLL_INTERVAL_MS);
    },
    [send, paneId, options.paneHeight],
  );

  const cleanupDrag = useCallback(() => {
    stopAutoScroll();
    if (isDraggingForSelectionRef.current && dragStartRef.current) {
      setSelectionStart({ ...dragStartRef.current });
    }
    // Releasing a drag in copy mode copies and leaves the mode, as tmux's
    // MouseDragEnd1Pane binding does.
    if (isDraggingForSelectionRef.current && copyModeActive) {
      send({ type: 'COPY_MODE_MOUSE_COPY', paneId });
    }
    dragStartRef.current = null;
    lastCellRef.current = null;
    isDraggingForSelectionRef.current = false;
    mouseButtonRef.current = null;
    detachDocumentMouseUp();
  }, [stopAutoScroll, copyModeActive, send, paneId, detachDocumentMouseUp]);

  const gridRect = useCallback(
    () => getGridRect(scrollRef.current, contentRef.current),
    [contentRef, scrollRef],
  );

  const pixelToCell = useCallback(
    (e: React.MouseEvent): { x: number; y: number } =>
      clientToCell(e, scrollRef.current, contentRef.current, charWidth, charHeight),
    [charWidth, charHeight, contentRef, scrollRef],
  );

  const mouseAt = useCallback(
    (e: { clientX: number; clientY: number }): ReportPosition =>
      reportPosition(
        e,
        scrollRef.current,
        contentRef.current,
        charWidth,
        charHeight,
        mousePixelsFlag,
        announcedCell,
      ),
    [charWidth, charHeight, contentRef, scrollRef, mousePixelsFlag, announcedCell],
  );

  /** Send a report now, and drop a motion still waiting for its frame: it would land after it. */
  const sendReport = useCallback(
    (button: number, at: ReportPosition, release: boolean) => {
      if (motionFrameRef.current !== null) {
        cancelAnimationFrame(motionFrameRef.current);
        motionFrameRef.current = null;
      }
      pendingMotionRef.current = null;
      lastReportAtRef.current = at;
      send({ type: 'DISPATCH_OP', op: mouseOp(paneId, button, at, release) });
    },
    [send, paneId],
  );

  /**
   * A motion report in pixels: at most one a frame, the latest, and only
   * when the pointer moved since the last report. A pixel position changes
   * on nearly every mousemove, many times a frame.
   */
  const sendPixelMotion = useCallback(
    (button: number, at: ReportPosition) => {
      pendingMotionRef.current = { button, at };
      if (motionFrameRef.current !== null) return;
      motionFrameRef.current = requestAnimationFrame(() => {
        motionFrameRef.current = null;
        const motion = pendingMotionRef.current;
        pendingMotionRef.current = null;
        if (!motion || samePosition(lastReportAtRef.current, motion.at)) return;
        lastReportAtRef.current = motion.at;
        send({ type: 'DISPATCH_OP', op: mouseOp(paneId, motion.button, motion.at, false) });
      });
    },
    [send, paneId],
  );

  /** The release of the button a tracking program got the press of, at the pane's nearest cell. */
  const releaseTracked = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const button = mouseButtonRef.current;
      detachDocumentMouseUp();
      if (button === null) return;
      mouseButtonRef.current = null;
      const cell = { width: charWidth, height: charHeight };
      const inside = clampToGrid(
        e,
        scrollRef.current,
        contentRef.current,
        cell,
        paneWidth,
        options.paneHeight,
      );
      sendReport(button, mouseAt(inside), true);
    },
    [
      detachDocumentMouseUp,
      charWidth,
      charHeight,
      scrollRef,
      contentRef,
      paneWidth,
      options.paneHeight,
      sendReport,
      mouseAt,
    ],
  );

  /**
   * A triple-click selects the line, in copy mode only: outside it the
   * browser selects the line itself.
   */
  const selectLine = useCallback(
    (e: React.MouseEvent) => {
      if (!copyModeActive) return;
      e.preventDefault();
      const cell = pixelToCell(e);
      send({ type: 'COPY_MODE_LINE_SELECT', paneId, row: cell.y });
    },
    [send, paneId, copyModeActive, pixelToCell],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (isPaneControl(e.target)) return;

      // A program that tracks the mouse gets every press, the third of a
      // fast run too; only where none does is a triple-click the app's.
      if (e.detail >= 3 && e.button === 0 && !mouseAnyFlag) {
        selectLine(e);
        return;
      }

      // Focus even a mouse-tracking pane (vim, htop) whose click is forwarded
      // as SGR, or typed input stays routed to the previous pane.
      haptics.trigger(10);
      send({ type: 'SELECT_PANE', paneId });
      // Browser focus follows: an IME composes only into an editable element.
      // Not on a right-click (or macOS's ctrl-click), though: focusing the
      // input moves the document selection into it, and the context menu is
      // about to ask what was selected. Not where the browser owns the drag
      // either: focusing collapses the page's selection as the drag begins.
      // There the keyboard actor hands focus over on release, if nothing was
      // selected.
      const browserOwnsDrag = !mouseAnyFlag && !copyModeActive;
      if (e.button !== 2 && !e.ctrlKey && !browserOwnsDrag) focusKeyboardInput(paneId);

      // Shift+click focuses only.
      if (e.shiftKey) {
        return;
      }

      if (mouseAnyFlag) {
        mouseButtonRef.current = e.button;
        sendReport(e.button, mouseAt(e), false);
        // The release is the program's wherever it happens: on another pane,
        // the chrome or outside the window.
        detachDocumentMouseUp();
        const releaseOutside = (up: MouseEvent) => {
          if (mouseAnyRef.current) releaseTracked(up);
          else cleanupDrag();
        };
        documentMouseUpRef.current = releaseOutside;
        document.addEventListener('mouseup', releaseOutside);
        return;
      }

      // The alternate screen hides tmux's scrollback, which is what a
      // drag-selection would select in.
      if (alternateOn) {
        return;
      }

      mouseButtonRef.current = e.button;

      if (e.button === 0) {
        const cell = pixelToCell(e);
        dragStartRef.current = { x: cell.x, y: Math.max(0, cell.y) };
        lastCellRef.current = null;
        isDraggingForSelectionRef.current = false;

        // A release outside the pane still ends the drag.
        detachDocumentMouseUp();
        documentMouseUpRef.current = cleanupDrag;
        document.addEventListener('mouseup', cleanupDrag);
      }
    },
    [
      send,
      paneId,
      mouseAnyFlag,
      copyModeActive,
      alternateOn,
      pixelToCell,
      mouseAt,
      sendReport,
      cleanupDrag,
      selectLine,
      detachDocumentMouseUp,
      releaseTracked,
    ],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (mouseButtonRef.current === null) return;

      if (mouseAnyFlag) {
        releaseTracked(e);
        return;
      }

      if (!isDraggingForSelectionRef.current && copyModeActive && e.button === 0) {
        if (!isPaneControl(e.target)) {
          const cell = pixelToCell(e);
          send({ type: 'COPY_MODE_SELECTION_CLEAR', paneId });
          send({
            type: 'COPY_MODE_CURSOR_MOVE',
            paneId,
            row: Math.max(0, cell.y),
            col: cell.x,
            relative: true,
          });
        }
      }

      cleanupDrag();
    },
    [send, paneId, mouseAnyFlag, copyModeActive, pixelToCell, releaseTracked, cleanupDrag],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (mouseButtonRef.current === null) {
        // Any-motion tracking: the program hears the pointer with no button
        // held too, though not over the pane's header or overlays.
        if (!mouseAnyFlag || !mouseAllFlag) return;
        if (isPaneControl(e.target)) return;
        const at = mouseAt(e);
        if (mousePixelsFlag) sendPixelMotion(HOVER_BUTTON, at);
        else if (!samePosition(lastReportAtRef.current, at)) sendReport(HOVER_BUTTON, at, false);
        return;
      }

      if (mouseAnyFlag) {
        // SGR motion: the button code plus 32.
        const dragButton = mouseButtonRef.current + 32;
        const at = mouseAt(e);
        if (mousePixelsFlag) sendPixelMotion(dragButton, at);
        else sendReport(dragButton, at, false);
        return;
      }

      // Everywhere but tmux's copy mode the browser owns the drag: no
      // preventDefault on the way is what lets its text selection happen.
      if (!copyModeActive) return;

      if (!dragStartRef.current || mouseButtonRef.current !== 0) return;

      const cell = pixelToCell(e);

      const now = Date.now();
      if (now - lastDragTimeRef.current < DRAG_THROTTLE_MS) return;
      lastDragTimeRef.current = now;

      if (!isDraggingForSelectionRef.current) {
        const dx = Math.abs(cell.x - dragStartRef.current.x);
        const dy = Math.abs(cell.y - dragStartRef.current.y);
        if (dx === 0 && dy === 0) return;

        isDraggingForSelectionRef.current = true;
        const start = dragStartRef.current;

        send({
          type: 'COPY_MODE_SELECTION_START',
          paneId,
          mode: 'char',
          row: start.y,
          col: start.x,
        });
        lastCellRef.current = { ...start };
      }

      const rect = gridRect();
      if (rect && isDraggingForSelectionRef.current) {
        const relY = e.clientY - rect.top;
        const isAbove = relY < 0;
        const isBelow = relY >= rect.height;

        if (isAbove || isBelow) {
          startAutoScroll(isAbove ? -1 : 1, cell.x);
          return;
        } else {
          stopAutoScroll();
        }
      }

      if (lastCellRef.current) {
        const clampedRow = Math.max(0, Math.min(cell.y, options.paneHeight - 1));
        send({
          type: 'COPY_MODE_CURSOR_MOVE',
          paneId,
          row: clampedRow,
          col: cell.x,
          relative: true,
        });
        lastCellRef.current = cell;
      }
    },
    [
      send,
      paneId,
      mouseAnyFlag,
      mouseAllFlag,
      mousePixelsFlag,
      copyModeActive,
      pixelToCell,
      mouseAt,
      sendReport,
      sendPixelMotion,
      gridRect,
      options.paneHeight,
      startAutoScroll,
      stopAutoScroll,
    ],
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent) => {
      // A tracking program's button stays down until its release.
      if (mouseAnyFlag && mouseButtonRef.current !== null) return;
      if (!isDraggingForSelectionRef.current) {
        dragStartRef.current = null;
        lastCellRef.current = null;
        mouseButtonRef.current = null;
        return;
      }

      const rect = gridRect();
      if (rect) {
        const relY = e.clientY - rect.top;
        const col = Math.max(0, wholeCells(e.clientX - rect.left, charWidth));
        if (relY >= rect.height) {
          startAutoScroll(1, col);
        } else if (relY < 0) {
          startAutoScroll(-1, col);
        }
      }
    },
    [mouseAnyFlag, gridRect, charWidth, startAutoScroll],
  );

  // A trackpad's wheel deltas are sub-line pixels.
  const wheelRemainder = useRef(0);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      handlePaneWheel(e, {
        send,
        paneId,
        charHeight,
        alternateOn,
        mouseAnyFlag,
        scrollbackOpen,
        inMode,
        mouseAt,
        scrollEl: scrollRef.current,
        historySize,
        forwardScrollToParent,
        wheelRemainder,
      });
    },
    [
      send,
      paneId,
      charHeight,
      alternateOn,
      mouseAnyFlag,
      scrollbackOpen,
      inMode,
      mouseAt,
      scrollRef,
      historySize,
      forwardScrollToParent,
    ],
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (isPaneControl(e.target)) return;
      if (mouseAnyFlag) return;
      // A triple-click is handleMouseDown's.
      if (e.detail >= 3) return;

      // Outside copy mode the browser selects the word itself, and knows the
      // word characters of every script.
      if (!copyModeActive) return;

      const cell = pixelToCell(e);
      send({ type: 'COPY_MODE_WORD_SELECT', paneId, row: cell.y, col: cell.x });
    },
    [send, paneId, mouseAnyFlag, copyModeActive, pixelToCell],
  );

  return {
    handleMouseDown,
    handleMouseUp,
    handleMouseMove,
    handleMouseLeave,
    handleWheel,
    handleDoubleClick,
    selectionStart,
  };
}
