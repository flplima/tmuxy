/**
 * The bar is divided into the same three columns as the body below it — a
 * cluster as wide as each sidebar, the tabs over the pane grid — so the
 * dividers line up.
 *
 * Its buttons are the items of three areas, `topbar.left`, `topbar.actions`
 * and `topbar.right` (bars/TopBarArea.tsx); the tab list between them is
 * not an item.
 *
 * In the desktop app the bar is also the window's title bar
 * (infra/desktopWindow.ts). On macOS the native menu bar replaces the app
 * menu, room is kept for the traffic-light buttons, and the bar reports its
 * height so those buttons stay centred on it.
 */

import { memo, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useAppSelector } from '../machines/appHooks';
import { selectSidebarLayout } from '../machines/selectors/panesAndSidebars';
import { selectSidebarHoldsKeyboard } from '../machines/selectors/keyboard';
import { CONTAINER_PADDING_X } from '../constants/layout';
import { isTauri } from '../infra/platform';
import {
  isMacTauri,
  reportTitlebarHeight,
  startWindowDrag,
  titlebarDoubleClick,
} from '../infra/desktopWindow';
import { LogProfiler } from './renderLog';
import { pressMovesWindow } from './titleBarPress';
import { WindowTabs } from './WindowTabs';
import { useWindowStyle } from './useWindowStyle';
import { TopBarItems, type TopBarScope } from './bars/TopBarArea';
import { TOPBAR_AREAS } from './bars/areas';
import { useBarAreas } from './bars/useBarAreas';
import './StatusBar.css';

/** A host's wrapper around the tab strip (the demo site frames it). */
export type RenderTabline = (props: { children: ReactNode }) => ReactNode;

/**
 * The tab strip's own buttons, at its right end: the `topbar.actions` area.
 * By default paging the strip comes before the "+", since it is about the
 * tabs already there, and a button that comes and goes must not push the
 * ones that do not. A phone's strip (components/phone/PhoneTabStrip.tsx)
 * leaves out the link's round trip: its bottom view, or held sideways its
 * left column, carries it.
 */
export function TabStripActions({ latency = true }: { latency?: boolean }) {
  const entries = useBarAreas(TOPBAR_AREAS);
  const scope: TopBarScope = { dockedLeft: false, dockedRight: false, latency };
  return (
    <div className="statusbar-actions">
      <TopBarItems area="topbar.actions" entries={entries} scope={scope} />
    </div>
  );
}

export const StatusBar = memo(function StatusBar({
  renderTabline,
}: {
  renderTabline?: RenderTabline;
}) {
  const { leftOpen, rightOpen, leftWidth, rightWidth } = useAppSelector(selectSidebarLayout);
  const leftFocused = useAppSelector((ctx) => selectSidebarHoldsKeyboard(ctx, 'left'));
  const rightFocused = useAppSelector((ctx) => selectSidebarHoldsKeyboard(ctx, 'right'));

  // Tauri's startDragging() swallows the native dblclick, so the second
  // mousedown of a double-click (e.detail === 2) performs the title-bar
  // gesture instead; the Rust side maps that gesture per OS.
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (!isTauri() || e.buttons !== 1 || !pressMovesWindow(e.currentTarget, e.target)) return;
    if (e.detail === 2) titlebarDoubleClick();
    else startWindowDrag();
  }, []);

  const dockedLeft = leftOpen;
  const windowStyle = useWindowStyle();
  const dockedRight = rightOpen;
  // A cluster spans its column minus what sits between the window's edge and
  // the cluster: the bar's inset and anything an embedder's `renderTabline`
  // puts there (the demo's traffic lights). Neither depends on the clusters'
  // widths, so measuring them cannot feed back.
  const innerRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState({ left: CONTAINER_PADDING_X, right: CONTAINER_PADDING_X });
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const measure = () => {
      const bar = inner.getBoundingClientRect();
      const left = leftRef.current?.getBoundingClientRect().left;
      const right = rightRef.current?.getBoundingClientRect().right;
      const next = {
        left: left === undefined ? CONTAINER_PADDING_X : left - bar.left,
        right: right === undefined ? CONTAINER_PADDING_X : bar.right - right,
      };
      setInset((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [dockedLeft, dockedRight]);
  const leftCluster = leftWidth - inset.left;
  const rightCluster = rightWidth - inset.right;
  const entries = useBarAreas(TOPBAR_AREAS);
  const scope: TopBarScope = { dockedLeft, dockedRight, latency: true };

  const defaultContent = (
    <>
      <div
        ref={leftRef}
        className={`statusbar-cluster statusbar-cluster-left${dockedLeft ? ' is-docked' : ''}${
          dockedLeft && leftFocused ? ' is-focused' : ''
        }`}
        style={dockedLeft ? { flex: `0 0 ${leftCluster}px`, width: leftCluster } : undefined}
      >
        {/* Room for the traffic lights — unless the No Title Bar style has
            hidden them, when the bar starts at the window's edge. Not an
            item: the window's own buttons sit there. */}
        {isMacTauri && windowStyle !== 'no-title-bar' && <div className="traffic-light-spacer" />}
        <TopBarItems area="topbar.left" entries={entries} scope={scope} />
      </div>
      <WindowTabs />
      {/* Tab-level actions at the strip's right end: they sit BEFORE the
          dock's cluster, so a docked column never covers them. */}
      <TabStripActions />
      <div
        ref={rightRef}
        className={`statusbar-cluster statusbar-cluster-right${dockedRight ? ' is-docked' : ''}${
          dockedRight && rightFocused ? ' is-focused' : ''
        }`}
        style={dockedRight ? { flex: `0 0 ${rightCluster}px`, width: rightCluster } : undefined}
      >
        <TopBarItems area="topbar.right" entries={entries} scope={scope} />
      </div>
    </>
  );

  return (
    <LogProfiler id="StatusBar">
      <div ref={reportTitlebarHeight} className="statusbar" onMouseDown={handleMouseDown}>
        <div ref={innerRef} className="statusbar-inner">
          {renderTabline ? renderTabline({ children: defaultContent }) : defaultContent}
        </div>
      </div>
    </LogProfiler>
  );
});
