import React, { type ReactNode } from 'react';
import type { TmuxPane } from '../domain/client';
import { swipeOffsetPx } from '../machines/gestures/gestures';
import type { RenderItem } from './PaneLayoutMorph';

interface AnimatedPaneWrapperProps {
  pane: TmuxPane;
  /** Effective React key (paneKeyOverrides honored), as `data-pane-key`:
   * the enter-animation FLIP finds the node by it after commit. */
  paneKey: string;
  className: string;
  style: React.CSSProperties;
  targetX: number;
  targetY: number;
  elevated: boolean;
  /** Replaces the translate3d: the zoom-collapse transform, or `''` while a
   *  pinch draws the pane (GestureStage owns its inline transform). */
  collapseTransform?: string;
  children: ReactNode;
}

export function AnimatedPaneWrapper({
  pane,
  paneKey,
  className,
  style,
  targetX,
  targetY,
  elevated,
  collapseTransform,
  children,
}: AnimatedPaneWrapperProps) {
  const transformStyle: React.CSSProperties = {
    ...style,
    transform: collapseTransform ?? `translate3d(${targetX}px, ${targetY}px, 0)`,
    zIndex: elevated ? 'var(--z-dragging)' : undefined,
  };

  return (
    <div
      data-pane-id={pane.tmuxId}
      data-pane-key={paneKey}
      className={className}
      style={transformStyle}
    >
      {children}
    </div>
  );
}

interface PaneLayoutItemProps {
  item: RenderItem;
  totalWidth: number;
  charWidth: number;
  draggedPaneId: string | null;
  /** The dragged pane follows the pointer (a Shift drag keeps it in place). */
  followsPointer: boolean;
  dragOffset: { x: number; y: number };
  groupSwitchPanes: ReadonlySet<string> | null;
  gesturePaneId: string | null;
  getPaneStyle: (pane: TmuxPane) => React.CSSProperties;
  getPaneClassName: (pane: TmuxPane, key: string) => string;
  renderChild: (pane: TmuxPane) => ReactNode;
}

export function PaneLayoutItem({
  item,
  totalWidth,
  charWidth,
  draggedPaneId,
  followsPointer,
  dragOffset,
  groupSwitchPanes,
  gesturePaneId,
  getPaneStyle,
  getPaneClassName,
  renderChild,
}: PaneLayoutItemProps) {
  const { key, pane, hidden, zoomCollapsed, swipeSide, foldTo } = item;

  if (foldTo) {
    // Joined to a group and parked: drawn on its way into its tab, then gone.
    return (
      <AnimatedPaneWrapper
        paneKey={key}
        pane={pane}
        className="pane-layout-item pane-inactive pane-group-joining"
        style={{ ...getPaneStyle(pane), ...foldTo }}
        targetX={0}
        targetY={0}
        elevated={false}
      >
        {renderChild(pane)}
      </AnimatedPaneWrapper>
    );
  }

  if (zoomCollapsed) {
    // A zoomed sibling fades where it is, settling about its own centre.
    // Its node persists by key, so the transition also runs on zoom out.
    return (
      <AnimatedPaneWrapper
        paneKey={key}
        pane={pane}
        className="pane-layout-item pane-inactive pane-zoom-collapsing"
        style={getPaneStyle(pane)}
        targetX={0}
        targetY={0}
        elevated={false}
        collapseTransform="scale(var(--zoom-collapse-scale))"
      >
        {renderChild(pane)}
      </AnimatedPaneWrapper>
    );
  }

  if (swipeSide !== 0) {
    // The tab a slide is pulling in, one grid width to the side.
    return (
      <AnimatedPaneWrapper
        paneKey={key}
        pane={pane}
        className="pane-layout-item pane-inactive pane-swipe-neighbor"
        style={getPaneStyle(pane)}
        targetX={swipeSide * swipeOffsetPx(totalWidth, charWidth)}
        targetY={0}
        elevated={false}
      >
        {renderChild(pane)}
      </AnimatedPaneWrapper>
    );
  }

  if (hidden) {
    // Another tab's pane stays mounted (display:none) so a tab switch shows it instantly.
    return (
      <AnimatedPaneWrapper
        paneKey={key}
        pane={pane}
        className="pane-layout-item pane-window-hidden"
        style={{ display: 'none' }}
        targetX={0}
        targetY={0}
        elevated={false}
      >
        {renderChild(pane)}
      </AnimatedPaneWrapper>
    );
  }

  const isDraggedPane = pane.tmuxId === draggedPaneId;
  const baseStyle = getPaneStyle(pane);

  const isGroupSwitchPane = groupSwitchPanes?.has(pane.tmuxId) ?? false;
  const style = isGroupSwitchPane ? { ...baseStyle, transition: 'none' } : baseStyle;

  const shouldFollowCursor = isDraggedPane && followsPointer;

  // A pinch draws this pane where the fingers have it: no transform of
  // React's own, so GestureStage's inline one stands.
  const pinched = pane.tmuxId === gesturePaneId;

  return (
    <AnimatedPaneWrapper
      paneKey={key}
      pane={pane}
      className={`${getPaneClassName(pane, key)}${pinched ? ' pane-gesture-growing' : ''}`}
      style={style}
      targetX={shouldFollowCursor ? dragOffset.x : 0}
      targetY={shouldFollowCursor ? dragOffset.y : 0}
      elevated={shouldFollowCursor}
      collapseTransform={pinched ? '' : undefined}
    >
      {renderChild(pane)}
    </AnimatedPaneWrapper>
  );
}
