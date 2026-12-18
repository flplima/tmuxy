/**
 * A float centred over the tab, or a drawer docked to an edge. The backdrop,
 * Esc and × all close the float, which kills its pane. A float closed or
 * minimized stays drawn, out of reach, until its leaving motion ends
 * (floatPresence.ts, floatMotion.ts).
 */

import React, { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { Modal, MODAL_HEADER_HEIGHT } from './Modal';
import './FloatPane.css';
import { Terminal } from './terminal/Terminal';
import { PaneHeader } from './PaneHeader';
import { AskOverlay } from './AskOverlay';
import { OfferBanner } from './OfferBanner';
import { paneWidgetOf } from './widgets/registry';
import { getTabText } from './paneTabDisplay';
import { useAppSend, useAppSelector } from '../machines/appHooks';
import {
  selectCharSize,
  selectContainerSize,
  selectPanePadding,
  selectPhoneLayout,
} from '../machines/selectors/layout';
import { selectMinimizedFloats, selectVisibleFloats } from '../machines/selectors/panesAndSidebars';
import { selectFocusedFloat } from '../machines/selectors/keyboard';
import { LogProfiler } from './renderLog';
import { FloatQueue } from './FloatQueue';
import { focusKeyboardInput } from '../infra/dom/mobileKeyboard';
import { hasNativeSelection } from '../infra/dom/nativeSelection';
import { useHeldWhileSelected } from './terminal/useHeldWhileSelected';
import { CONTAINER_PADDING_BOTTOM, containerPaddingX } from '../constants/layout';
import type { FloatPaneState } from '../machines/types/domain';
import type { TmuxPane } from '../domain/client';
import { wholeCells } from '../domain/cellGeometry';
import type { PaneId } from '../domain/ids';
import { arrivingPills, shownFloats, useFloatPresence, type FloatMotion } from './floatPresence';
import { pillOf, startFloatMotion, type PillBoxes } from './floatMotion';

interface FloatPaneProps {
  floatState: FloatPaneState;
  /** Its place among the visible floats, lowest first. */
  stack: number;
  motion: FloatMotion;
  pillBoxes: PillBoxes;
  /** Its leaving motion has ended: it can go. Stable, so a motion starts once. */
  onLeft: (paneId: PaneId) => void;
}

export function FloatPane(props: FloatPaneProps) {
  return (
    <LogProfiler id={`FloatPane:${props.floatState.paneId}`}>
      <FloatPaneInner {...props} />
    </LogProfiler>
  );
}

/** The float's pane; once tmux has killed it (a closed float fading out), its last frame. */
function useHeldPane(paneId: PaneId): TmuxPane | undefined {
  const live = useAppSelector((ctx) => ctx.panes.find((p: TmuxPane) => p.tmuxId === paneId));
  const last = useRef(live);
  if (live) last.current = live;
  return live ?? last.current;
}

/** Starts the float's motion on its box once per motion: a resize or a new frame of its text does not restart it. */
function useFloatMotion(
  paneId: PaneId,
  motion: FloatMotion,
  pillBoxes: PillBoxes,
  onLeft: (paneId: PaneId) => void,
) {
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    return startFloatMotion({
      el,
      motion,
      pill: motion === 'minimize' ? pillOf(el, paneId) : null,
      pillBox: pillBoxes.get(paneId) ?? null,
      onLeft: () => onLeft(paneId),
    });
  }, [motion, paneId, pillBoxes, onLeft]);
  return boxRef;
}

function FloatPaneInner({ floatState, stack, motion, pillBoxes, onLeft }: FloatPaneProps) {
  const send = useAppSend();
  const pane = useHeldPane(floatState.paneId);
  const leaving = motion === 'leave' || motion === 'minimize';
  const boxRef = useFloatMotion(floatState.paneId, motion, pillBoxes, onLeft);
  // A float on its way out has handed the keyboard on.
  const isFocused = useAppSelector(
    (ctx) => !leaving && selectFocusedFloat(ctx) === floatState.paneId,
  );
  const { charHeight } = useAppSelector(selectCharSize);
  const { width: containerWidth, height: containerHeight } = useAppSelector(selectContainerSize);
  const paddingX = containerPaddingX(useAppSelector(selectPhoneLayout));
  // A theme's inner pane padding, round the float's text as round a tiled
  // pane's: the box grows by it, the cells stay the ones tmux sized.
  const pad = useAppSelector(selectPanePadding);

  const handleClose = useCallback(() => {
    send({ type: 'CLOSE_FLOAT', paneId: floatState.paneId });
  }, [send, floatState.paneId]);

  const handleMinimize = useCallback(() => {
    send({ type: 'MINIMIZE_FLOAT', paneId: floatState.paneId, minimized: true });
  }, [send, floatState.paneId]);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      send({ type: 'SELECT_PANE', paneId: floatState.paneId });
      // The click that ends a drag over the float's text: focusing the input
      // would collapse the selection the drag just made.
      if (!hasNativeSelection()) focusKeyboardInput(floatState.paneId);
    },
    [send, floatState.paneId],
  );

  if (!pane) return null;

  const title = getTabText(pane);
  const { drawer, backdrop, hideHeader } = floatState;
  // A drawer's header is the modal's (`.modal-header`, Modal.css); a float's
  // is its pane header, one terminal row (`--pane-header-height`).
  const headerHeight = hideHeader ? 0 : drawer ? MODAL_HEADER_HEIGHT : charHeight;

  // The overlay covers the pane container's padding box while the measured
  // container is its content box, so a drawer adds the padding back to span it.
  if (drawer) {
    const isHorizontal = drawer === 'left' || drawer === 'right';
    const spanWidth = containerWidth + paddingX * 2;
    const spanHeight = containerHeight + CONTAINER_PADDING_BOTTOM;

    const floatWidth = isHorizontal ? floatState.width + 2 * pad : spanWidth;
    const floatHeight = isHorizontal ? spanHeight : floatState.height + 2 * pad + headerHeight;
    const terminalHeight = floatHeight - headerHeight;
    const terminalRows = wholeCells(terminalHeight - 2 * pad, charHeight);

    const containerStyle: React.CSSProperties = {};
    if (drawer === 'left') {
      containerStyle.left = 0;
      containerStyle.top = 0;
    } else if (drawer === 'right') {
      containerStyle.right = 0;
      containerStyle.top = 0;
    } else if (drawer === 'top') {
      containerStyle.left = 0;
      containerStyle.top = 0;
    } else {
      containerStyle.left = 0;
      containerStyle.bottom = 0;
    }

    return (
      <Modal
        open={true}
        onClose={handleClose}
        title={title}
        width={floatWidth}
        stack={stack}
        className={`drawer drawer-${drawer}`}
        containerStyle={containerStyle}
        backdrop={backdrop}
        hideHeader={hideHeader}
        closable
      >
        <FloatSurface
          pane={pane}
          isFocused={isFocused}
          terminalRows={terminalRows}
          onClick={handleClick}
          style={{ width: floatWidth, height: terminalHeight }}
          contentStyle={{ padding: pad }}
        />
      </Modal>
    );
  }

  // Centred on the content box the grid fills; the overlay spans the padding box.
  const terminalRows = wholeCells(floatState.height, charHeight);
  const floatWidth = floatState.width + 2 * pad;
  const contentHeight = floatState.height + 2 * pad;
  const floatHeight = contentHeight + headerHeight;
  const left = paddingX + Math.max(0, (containerWidth - floatWidth) / 2);
  const top = Math.max(0, (containerHeight - floatHeight) / 2);

  return (
    <Modal
      open={true}
      onClose={handleClose}
      title={title}
      width={floatWidth}
      stack={stack}
      className="float-modal"
      containerStyle={{ left, top, width: floatWidth, height: floatHeight }}
      containerRef={boxRef}
      inert={leaving}
      backdrop={backdrop}
      hideHeader
      closable
    >
      <FloatSurface
        pane={pane}
        isFocused={isFocused}
        terminalRows={terminalRows}
        onClick={handleClick}
        contentStyle={{ height: contentHeight, padding: pad }}
      >
        {!hideHeader && (
          <PaneHeader
            paneId={floatState.paneId}
            isFloat
            floatFocused={isFocused}
            onFloatClose={handleClose}
            onFloatMinimize={handleMinimize}
          />
        )}
      </FloatSurface>
    </Modal>
  );
}

/**
 * A float's own surface, centred or a drawer: the box a click selects its
 * pane by, an image is dropped on, and a send's question and a restore's
 * offer are drawn in, over its text and under its header.
 */
function FloatSurface({
  pane,
  isFocused,
  terminalRows,
  onClick,
  style,
  contentStyle,
  children,
}: {
  pane: TmuxPane;
  isFocused: boolean;
  terminalRows: number;
  onClick: (e: React.MouseEvent) => void;
  /** A drawer's box, under the modal's header; a centred float fills its modal. */
  style?: React.CSSProperties;
  contentStyle: React.CSSProperties;
  /** The float's own header, over its text. */
  children?: React.ReactNode;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <div
      // A float can be marked too (`prefix m` in it, then `join-pane -s`).
      className={`float-container${pane.marked ? ' pane-marked' : ''}`}
      style={style}
      onClick={onClick}
      tabIndex={-1}
      data-pane-id={pane.tmuxId}
    >
      {children}
      <div ref={contentRef} className="float-content" style={contentStyle}>
        <FloatBody
          pane={pane}
          isFocused={isFocused}
          terminalRows={terminalRows}
          contentRef={contentRef}
        />
        {/* `tmuxy pane send -t` can hang a question on a float too. */}
        <AskOverlay paneId={pane.tmuxId} />
        <OfferBanner paneId={pane.tmuxId} />
      </div>
    </div>
  );
}

/**
 * The widget its pane shows (the session switcher opens as a float), or the
 * terminal. Not `WidgetPane`: that adds its own `PaneHeader` and a
 * `height: 100%` wrapper, which would give the float two headers and a box
 * fighting the float's fixed height.
 */
function FloatBody({
  pane,
  isFocused,
  terminalRows,
  contentRef,
}: {
  pane: TmuxPane;
  isFocused: boolean;
  terminalRows: number;
  /** The box the terminal is drawn in: a selection inside it holds the screen still. */
  contentRef: RefObject<HTMLDivElement | null>;
}) {
  // Held still while the browser has a selection on it, as a tiled pane is.
  const shown = useHeldWhileSelected(
    { content: pane.content, cursorX: pane.cursorX, cursorY: pane.cursorY },
    contentRef,
    true,
  );
  const widget = paneWidgetOf(pane);
  if (widget) {
    const WidgetComponent = widget.definition.component;
    return <WidgetComponent paneId={pane.tmuxId} lines={widget.lines} />;
  }
  return (
    <Terminal
      content={shown.content}
      cursorX={shown.cursorX}
      cursorY={shown.cursorY}
      isActive={isFocused}
      height={terminalRows}
      inMode={pane.inMode}
      copyCursorX={pane.copyCursorX}
      copyCursorY={pane.copyCursorY}
      width={pane.width}
      selectionPresent={pane.selectionPresent}
      selectionStartX={pane.selectionStartX}
      selectionStartY={pane.selectionStartY}
      cursorShape={pane.cursorShape}
      // A mouse-tracking program's drag is its own.
      selectable={!pane.mouseAnyFlag}
    />
  );
}

/**
 * The floats of the tab the user is on: a float belongs to the tab it was
 * opened over, so switching tabs takes it off screen.
 */
export function FloatContainer({ queueSlot }: { queueSlot: HTMLElement | null }) {
  const visible = useAppSelector(selectVisibleFloats);
  const minimized = useAppSelector(selectMinimizedFloats);
  const windowId = useAppSelector((ctx) => ctx.activeWindowId);
  const { presence, settle } = useFloatPresence(visible, minimized, windowId);
  const pillBoxes = useRef<PillBoxes>(new Map()).current;

  return (
    <>
      {shownFloats(presence).map(({ float, stack, motion }) => (
        <FloatPane
          key={float.paneId}
          floatState={float}
          stack={stack}
          motion={motion}
          pillBoxes={pillBoxes}
          onLeft={settle}
        />
      ))}
      <FloatQueue arriving={arrivingPills(presence)} pillBoxes={pillBoxes} slot={queueSlot} />
    </>
  );
}
