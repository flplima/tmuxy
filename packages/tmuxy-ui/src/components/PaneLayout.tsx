/** Split, kill and geometry morphs: see docs/STATE-MANAGEMENT-UPDATES.md "Pane enter/leave animations". */

import React, { useCallback, useReducer, useRef, useMemo, ReactNode } from 'react';
import { ResizeDividers } from './ResizeDividers';
import {
  centeringOffset as gridCenteringOffset,
  gridExtent,
  gridPixelSize,
  paneBox,
  paneContentPadding,
} from '../domain/paneGeometry';
import { useAppSelector, useAppSend, useIsDragging, useIsResizing } from '../machines/appHooks';
import {
  selectVisiblePanes,
  selectActiveLayoutMotion,
  selectActivePaneTree,
  selectHiddenWindowPanes,
  selectGroupSwitchPaneIds,
  selectGridSlack,
  selectZoomedPaneId,
} from '../machines/selectors/panesAndSidebars';
import {
  selectDraggedPaneId,
  selectDragOffsetX,
  selectDragOffsetY,
  selectGridDimensions,
  selectContainerSize,
  selectDropTarget,
  selectShiftDrag,
} from '../machines/selectors/layout';
import {
  selectEnableAnimations,
  selectSuppressLayoutTransition,
  selectPaneKeyOverrides,
  selectSwipeNeighbor,
  selectSwipeStill,
  selectGesturePaneId,
} from '../machines/selectors/ui';
import { selectKeyboardElsewhere } from '../machines/selectors/keyboard';
import type { TmuxPane } from '../domain/client';
import { leavingClass, liveLeaves, type LeaveAnim } from './paneLeave';
import {
  detectPaneLifecycle,
  usePaneMorphCommit,
  useRenderedPanesAndView,
  type EnterAnim,
  type RenderedPaneView,
  type RenderItem,
  type ShiftAnim,
  type ZoomExpand,
} from './PaneLayoutMorph';
import { PaneLayoutItem } from './AnimatedPaneWrapper';
import { usePaneZoomObserver } from './paneWrapperHooks';
import { useMorphContentAnchor } from './paneContentAnchor';
import { GroupDragCues } from './GroupDragCues';
import { LayoutDragCues } from './LayoutDragCues';
import { slideClasses, useLayoutSlide } from './layoutSlide';
import { isCovered, layoutMotionProps, lookClasses, lookStyle } from '../domain/paneLook';
import { detectGroupMotions, useGroupMotionCommit, usePaneGroupMotion } from './paneGroupMotion';
import { useDropGlide } from './paneDropGlide';
import { detectRefold, refoldClass, useRefold, useRefoldCommit } from './paneRefold';

interface PaneLayoutProps {
  children: (pane: TmuxPane) => ReactNode;
}

/** An entering pane's classes: a member a Shift drag took out of its group also fades in on its own clock. */
const enteringClasses = (anim: EnterAnim): string[] =>
  anim.groupLeave ? ['pane-entering', 'pane-group-leaving'] : ['pane-entering'];

const hasCoveredCard = (view: ReadonlyMap<string, RenderedPaneView> | null) =>
  view !== null && [...view.values()].some(({ pane, hidden }) => !hidden && isCovered(pane));

/**
 * The layout's class while a pane comes or goes where cards lie behind one
 * another: held till it is done, since a stack closed down to one pane has no
 * card left.
 */
function useWholeCards(
  moving: number,
  before: ReadonlyMap<string, RenderedPaneView> | null,
  now: ReadonlyMap<string, RenderedPaneView>,
): string {
  const held = useRef(false);
  held.current = moving > 0 && (held.current || [before, now].some(hasCoveredCard));
  return held.current ? ' pane-layout-whole-cards' : '';
}

/** The clock of the tab's layout. One that takes no time over its panes' moves has none of them. */
function useLayoutMotion() {
  const layoutMotion = useAppSelector(selectActiveLayoutMotion);
  const animations = useAppSelector(selectEnableAnimations);
  return {
    motion: layoutMotionProps(layoutMotion),
    enableAnimations: animations && layoutMotion?.ms !== 0,
  };
}

export function PaneLayout({ children }: PaneLayoutProps) {
  const send = useAppSend();

  const visiblePanes = useAppSelector(selectVisiblePanes);
  const hiddenWindowPanes = useAppSelector(selectHiddenWindowPanes);
  const draggedPaneId = useAppSelector(selectDraggedPaneId);
  const dropTarget = useAppSelector(selectDropTarget);
  const {
    charWidth,
    charHeight,
    totalWidth: serverTotalWidth,
    totalHeight: serverTotalHeight,
  } = useAppSelector(selectGridDimensions);
  const { width: containerWidth } = useAppSelector(selectContainerSize);
  const dragOffsetX = useAppSelector(selectDragOffsetX);
  const dragOffsetY = useAppSelector(selectDragOffsetY);
  const suppressLayoutTransition = useAppSelector(selectSuppressLayoutTransition);
  const groupSwitchPanes = useAppSelector(selectGroupSwitchPaneIds);
  const paneKeyOverrides = useAppSelector(selectPaneKeyOverrides);
  // A theme's inner padding, as room shared out between the cards.
  const slack = useAppSelector(selectGridSlack);

  // The active cue means "the keyboard is in this tiled pane".
  const keyboardElsewhere = useAppSelector(selectKeyboardElsewhere);
  const activeWindowId = useAppSelector((ctx) => ctx.activeWindowId);
  // tmux shows only the zoomed pane; the others would otherwise paint under
  // it and show through its translucent surface.
  const zoomedPaneId = useAppSelector(selectZoomedPaneId);
  const paneTree = useAppSelector(selectActivePaneTree);
  const { motion, enableAnimations } = useLayoutMotion();
  const allPanes = useAppSelector((ctx) => ctx.panes);
  // A trackpad gesture, as far as the panes are concerned. Each of these
  // changes once per gesture, never per step - GestureStage draws the steps.
  const swipeNeighbor = useAppSelector(selectSwipeNeighbor);
  const swipeStill = useAppSelector(selectSwipeStill);
  const gesturePaneId = useAppSelector(selectGesturePaneId);
  const isDragging = useIsDragging();
  const isResizing = useIsResizing();
  // Shift held, the dragged pane stays where it is and a chip follows the pointer.
  const shiftDrag = useAppSelector(selectShiftDrag);

  const dragOffset = useMemo(
    () => ({ x: dragOffsetX, y: dragOffsetY }),
    [dragOffsetX, dragOffsetY],
  );

  // Other windows' panes sit in independent layouts; centring on them would
  // put the active window's grid off-centre.
  const { totalWidth, totalHeight } = useMemo(() => {
    const { cols, rows } = gridExtent(visiblePanes, null, {
      cols: serverTotalWidth,
      rows: serverTotalHeight,
    });
    return { totalWidth: cols, totalHeight: rows };
  }, [visiblePanes, serverTotalWidth, serverTotalHeight]);

  const hPadding = paneContentPadding(charWidth);
  const grid = useMemo(
    () => gridPixelSize(totalWidth, totalHeight, charWidth, charHeight, slack),
    [totalWidth, totalHeight, charWidth, charHeight, slack],
  );

  // .pane-layout is inset by the container's padding (CSS), so pane positions
  // are relative to the content box ResizeObserver measured. A drag keeps the
  // origin it started with (DragState.origin), the one its hit test uses.
  const liveCenteringOffset = useMemo(
    () => gridCenteringOffset(containerWidth, grid.width),
    [containerWidth, grid.width],
  );
  const dragOrigin = useAppSelector((ctx) => ctx.drag?.origin ?? null);
  const centeringOffset = dragOrigin ?? liveCenteringOffset;

  const containerRef = useRef<HTMLDivElement>(null);
  const { refs: groupMotion, groupOfPane } = usePaneGroupMotion(
    containerRef,
    draggedPaneId,
    isDragging,
  );

  const [, bumpAnimTick] = useReducer((x: number) => x + 1, 0);
  // A folded card dragged among the cards: its row stays, faint, and the
  // cards making room for it once moved hide their title until they land.
  const slide = useLayoutSlide(containerRef, visiblePanes, enableAnimations, bumpAnimTick);
  const keptInPlace = shiftDrag || slide.lifted !== null;
  const enterAnimsRef = useRef(new Map<string, EnterAnim>());
  const shiftAnimsRef = useRef(new Map<string, ShiftAnim>());
  // For the zoom-out siblings coming back; the zooming pane's own grow/shrink is
  // usePaneZoomObserver's.
  const prevZoomedRef = useRef<string | null>(null);
  // On zoom out the siblings lose `pane-zoom-collapsing` in the same commit that
  // suppresses layout transitions; `pane-zoom-expanding` carries a gated
  // transition so they do not snap back to their slots.
  const zoomExpandRef = useRef<ZoomExpand | null>(null);
  const leavingRef = useRef(new Map<string, LeaveAnim>());
  const refoldRef = useRefold();
  const prevViewRef = useRef<Map<string, RenderedPaneView> | null>(null);
  const prevActiveWindowIdRef = useRef<string | null | undefined>(undefined);
  const prevAllPaneIdsRef = useRef<Set<string>>(new Set());

  const getPaneStyle = useCallback(
    (pane: TmuxPane): React.CSSProperties => {
      // A collapsed stacked pane (height 1) renders as 2 rows, header plus a
      // blank content row, as tmux does; TerminalPane hides that row.
      const paneSlack = slack.panes.get(pane.tmuxId);
      const box = paneBox(
        pane,
        charWidth,
        charHeight,
        centeringOffset.x,
        centeringOffset.y,
        paneSlack,
      );
      return {
        position: 'absolute',
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        // Half a cell each side, so the text aligns to the tmux column grid.
        '--pane-h-padding-left': `${hPadding}px`,
        '--pane-h-padding-right': `${hPadding}px`,
        // Half the card's slack each side: the text centred in it.
        '--pane-slack-x': `${(paneSlack?.extraX ?? 0) / 2}px`,
        '--pane-slack-y': `${(paneSlack?.extraY ?? 0) / 2}px`,
        ...(pane.look && lookStyle(pane.look, charHeight)),
      } as React.CSSProperties;
    },
    [charWidth, charHeight, centeringOffset, hPadding, slack],
  );

  const getPaneClassName = useCallback(
    (pane: TmuxPane, key: string): string => {
      const classes = ['pane-layout-item'];
      const isActive = pane.active && !keyboardElsewhere;
      classes.push(isActive ? 'pane-active' : 'pane-inactive');
      if (pane.marked) classes.push('pane-marked');
      if (pane.look) classes.push(...lookClasses(pane.look));
      if (pane.tmuxId === zoomedPaneId) {
        classes.push('pane-zoomed');
      }
      const zoomExpand = zoomExpandRef.current;
      if (zoomExpand?.keys.has(key)) {
        classes.push('pane-zoom-expanding');
        if (zoomExpand.reversing.has(key)) classes.push('pane-zoom-reversing');
      }
      if (pane.tmuxId === draggedPaneId) {
        // Under Shift, or under its layout's rules, it stays where it is: the chip carries it.
        if (!keptInPlace) classes.push('pane-dragging');
      } else if (enterAnimsRef.current.has(key)) {
        classes.push(...enteringClasses(enterAnimsRef.current.get(key)!));
      } else if (shiftAnimsRef.current.has(key)) {
        classes.push('pane-shifting');
      }
      classes.push(...slideClasses(pane.tmuxId, slide));
      if (groupMotion.switchIns.current.has(key)) classes.push('pane-group-switch-in');
      if (swipeStill) classes.push('pane-swipe-still');
      return classes.join(' ');
    },
    [
      draggedPaneId,
      keptInPlace,
      slide,
      keyboardElsewhere,
      zoomedPaneId,
      swipeStill,
      groupMotion.switchIns,
    ],
  );

  // Detection in the render phase only adds, keyed, so StrictMode's double
  // render is a no-op; deletions happen in effects.

  const { renderedPanes, currView } = useRenderedPanesAndView({
    visiblePanes,
    hiddenWindowPanes,
    paneKeyOverrides,
    zoomedPaneId,
    swipeNeighbor,
    charWidth,
    charHeight,
    centeringOffset,
  });

  const prevView = prevViewRef.current;
  const lifecycleEnabled =
    prevView !== null &&
    enableAnimations &&
    !isDragging &&
    !isResizing &&
    activeWindowId === prevActiveWindowIdRef.current;

  const holdShifts = detectGroupMotions({
    enabled: lifecycleEnabled,
    refs: groupMotion,
    prevView,
    currView,
    prevAllPaneIds: prevAllPaneIdsRef.current,
    allPanes,
    groupOfPane,
    container: containerRef.current,
    enterAnims: enterAnimsRef.current,
  });

  detectPaneLifecycle({
    holdShifts,
    layoutRef: containerRef,
    lifecycleEnabled,
    prevView,
    currView,
    zoomedPaneId,
    prevZoomedRef,
    zoomExpandRef,
    container: containerRef.current,
    paneKeyOverrides,
    allPanes,
    prevAllPaneIdsRef,
    enterAnimsRef,
    shiftAnimsRef,
    leavingRef,
    draggedPaneId,
    groupSwitchPanes,
  });

  detectRefold({
    enabled: lifecycleEnabled,
    zoomedPaneId,
    enters: enterAnimsRef.current,
    leaves: leavingRef.current,
    refold: refoldRef,
    prevView,
    currView,
    container: containerRef.current,
  });

  const moving = enterAnimsRef.current.size + liveLeaves(leavingRef.current);
  const wholeCards = useWholeCards(moving, prevView, currView);

  const renderItems: RenderItem[] = [
    ...renderedPanes.map(({ pane, hidden, zoomCollapsed, swipeSide }) => ({
      key: paneKeyOverrides[pane.tmuxId] ?? pane.tmuxId,
      pane,
      hidden,
      zoomCollapsed,
      swipeSide,
    })),
    // A pane joined by a Shift drag, parked now, drawn while it folds into its tab.
    ...[...groupMotion.folds.current].map(([key, fold]) => ({
      key,
      pane: fold.pane,
      hidden: false,
      zoomCollapsed: false,
      swipeSide: 0,
      foldTo: fold.toBox,
    })),
  ];

  usePaneMorphCommit({
    containerRef,
    currView,
    zoomedPaneId,
    activeWindowId,
    allPanes,
    enterAnimsRef,
    shiftAnimsRef,
    leavingRef,
    zoomExpandRef,
    prevZoomedRef,
    prevViewRef,
    prevActiveWindowIdRef,
    prevAllPaneIdsRef,
    bumpAnimTick,
  });

  useGroupMotionCommit(groupMotion, containerRef, bumpAnimTick);

  // What comes and goes slides by a row at most.
  useRefoldCommit(refoldRef, containerRef, bumpAnimTick);

  useMorphContentAnchor(containerRef, currView);

  useDropGlide({
    containerRef,
    draggedPaneId,
    keptInPlace,
    dragOffset,
    currView,
    paneKeyOverrides,
  });
  // A close alone: the panes left grow on the leave's clock, the copy's.

  usePaneZoomObserver({
    containerRef,
    totalWidth,
    totalHeight,
    charWidth,
    charHeight,
    zoomedPaneId,
    send,
  });

  return (
    <div
      ref={containerRef}
      className={`pane-layout ${isDragging ? 'pane-layout-dragging' : ''} ${isResizing || suppressLayoutTransition ? 'pane-layout-resizing' : ''} ${!enableAnimations ? 'pane-layout-no-animations' : ''}${motion.className}${leavingClass(leavingRef.current, enterAnimsRef.current)}${refoldClass(refoldRef.current)}${wholeCards}`}
      style={motion.style}
    >
      {renderItems.map((item) => (
        <PaneLayoutItem
          key={item.key}
          item={item}
          totalWidth={totalWidth}
          charWidth={charWidth}
          draggedPaneId={draggedPaneId}
          followsPointer={isDragging && !keptInPlace}
          dragOffset={dragOffset}
          groupSwitchPanes={groupSwitchPanes}
          gesturePaneId={gesturePaneId}
          getPaneStyle={getPaneStyle}
          getPaneClassName={getPaneClassName}
          renderChild={children}
        />
      ))}

      {dropTarget &&
        isDragging &&
        !keptInPlace &&
        (() => {
          const box = paneBox(
            dropTarget,
            charWidth,
            charHeight,
            centeringOffset.x,
            centeringOffset.y,
            // The ghost is the target pane's cells: its card is that pane's.
            slack.panes.get(
              visiblePanes.find(
                (p) =>
                  p.x === dropTarget.x &&
                  p.y === dropTarget.y &&
                  p.width === dropTarget.width &&
                  p.height === dropTarget.height,
              )?.tmuxId ?? '',
            ),
          );
          return <div className="pane-drag-ghost" style={{ position: 'absolute', ...box }} />;
        })()}

      <LayoutDragCues />

      {isDragging && (
        <GroupDragCues
          panes={visiblePanes}
          charWidth={charWidth}
          charHeight={charHeight}
          origin={centeringOffset}
          slack={slack}
        />
      )}

      <ResizeDividers
        panes={visiblePanes}
        paneTree={paneTree}
        charWidth={charWidth}
        charHeight={charHeight}
        centeringOffset={centeringOffset}
        slack={slack}
      />
    </div>
  );
}
