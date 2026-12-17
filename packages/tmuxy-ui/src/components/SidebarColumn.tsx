/**
 * Geometry is a contract with the backend: `size_windows`
 * (tmuxy-core/src/control_mode/monitor_core/sizing.rs) sizes a `sidebar-*`
 * window to `sidebar_dock::cols`, so the column must be drawn at exactly that
 * many cells (LEFT/RIGHT_SIDEBAR_COLS by default) or the pane would wrap at a
 * width the UI doesn't render.
 */

import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import { TerminalPane } from './terminal/TerminalPane';
import { SidebarTree } from './SidebarTree';
import { SidebarList } from './SidebarList';
import { WidgetPane } from './WidgetPane';
import { paneWidgetOf } from './widgets/registry';
import { useAppSelector } from '../machines/appHooks';
import { selectShownPanel } from '../machines/selectors/sidebarPanels';
import type { SidebarPanel } from '../domain/ui/panels';
import { selectColumnCell, selectSidebarCellMetrics } from '../machines/selectors/layout';
import { gridFontStyle } from '../infra/fontSizeManager';
import { cellMetricsStyle } from '../infra/dom/cellMetrics';
import { SidebarResizeHandle } from './SidebarResizeHandle';
import type { TmuxPane } from '../domain/client';

interface SidebarColumnProps {
  side: 'left' | 'right';
  /** px: its cells and the padding on each side. */
  width: number;
  /** px: the theme's inner pane padding round a terminal it shows (selectSidebarLayout). */
  padding: number;
  focused: boolean;
  /** The column's pane, or null while its window is still being broken out. */
  pane: TmuxPane | null;
  /** The column was asked to open but its pane never appeared (see SIDEBAR_START_TIMEOUT). */
  startFailed: boolean;
  /** Shown over the panes for a hover, not docked beside them (useSidebarPeek). */
  peek?: boolean;
  onFocus: () => void;
  /** The failure state's close button. */
  onClose: () => void;
  testId: string;
}

export const SidebarColumn = memo(function SidebarColumn({
  side,
  width,
  padding,
  focused,
  pane,
  startFailed,
  peek = false,
  onFocus,
  onClose,
  testId,
}: SidebarColumnProps) {
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onFocus();
    },
    [onFocus],
  );

  const dock = useAppSelector(selectSidebarCellMetrics);
  const tree = useAppSelector(selectColumnCell);
  const cellVars = (
    side === 'right'
      ? {
          ...gridFontStyle(dock.fontSize),
          '--line-height-terminal': `${dock.lineHeight}px`,
          ...cellMetricsStyle(dock),
        }
      : { ...gridFontStyle(tree.fontSize), ...cellMetricsStyle(tree) }
  ) as CSSProperties;

  return (
    <aside
      className={`sidebar-column sidebar-column-${side}${focused ? ' is-focused' : ''}${
        peek ? ' is-peek' : ''
      }`}
      // The width is a custom property, not the width itself, so the
      // stylesheet can pin the column to it on all four axes: `flex: 0 0`
      // alone still lets a wide child stretch the column, silently desyncing
      // it from the cell count the backend sized the pane to.
      style={
        {
          '--sidebar-width': `${width}px`,
          '--sidebar-padding': `${padding}px`,
          ...cellVars,
        } as CSSProperties
      }
      onClick={handleClick}
      data-testid={testId}
    >
      <div className="sidebar-body">
        <SidebarPane
          side={side}
          pane={pane}
          padding={padding}
          focused={focused}
          startFailed={startFailed}
          onClose={onClose}
        />
      </div>
      <SidebarResizeHandle
        side={side}
        windowId={pane?.windowId ?? null}
        width={width - 2 * padding}
      />
    </aside>
  );
});

export function SidebarGlyph({ side }: { side: 'left' | 'right' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor">
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" strokeWidth="1.3" />
      <rect
        x={side === 'left' ? 2 : 9.5}
        y="2.75"
        width="4.5"
        height="10.5"
        rx="1.5"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

/** What the failure state says the column's pane was asked to run. */
function startCommand(panel: SidebarPanel): string {
  if (panel.view === 'builtin' || panel.view === 'list') return 'tmuxy widget tree';
  if (panel.view === 'page') return `tmuxy open ${panel.page ?? ''}`;
  return panel.exec?.join(' ') ?? 'the default shell';
}

/**
 * What the column shows is its panel (docs/CUSTOMIZATION.md): the tree and a
 * `list` are drawn here, whatever the window's pane runs, rather than waiting
 * for a widget's marker to reach the screen; a `pane` or `page` panel is the
 * window's pane, which a switch swaps in (`domain/ui/panels.ts`).
 */
function SidebarPane({
  side,
  pane,
  padding,
  focused,
  startFailed,
  onClose,
}: {
  side: 'left' | 'right';
  pane: TmuxPane | null;
  padding: number;
  focused: boolean;
  startFailed: boolean;
  onClose: () => void;
}) {
  const dock = useAppSelector(selectSidebarCellMetrics);
  const dockCell = useMemo(
    () => ({ width: dock.cellWidth, height: dock.lineHeight }),
    [dock.cellWidth, dock.lineHeight],
  );
  const panel = useAppSelector((ctx) => selectShownPanel(ctx, side));

  if (!pane) {
    if (startFailed) {
      return (
        <div className="sidebar-start-failed" role="alert" data-testid={`sidebar-${side}-failed`}>
          <p className="sidebar-start-failed-title">
            The {panel.title ?? panel.id} pane did not start.
          </p>
          <p>
            tmux was asked to run <code>{startCommand(panel)}</code> in a new pane and it exited at
            once or never appeared. Check that the tmuxy CLI is on this server&apos;s PATH.
          </p>
          <button
            type="button"
            className="sidebar-start-failed-close"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            Close
          </button>
        </div>
      );
    }
    return <div className="sidebar-placeholder">starting…</div>;
  }

  if (panel.view === 'builtin') return <SidebarTree side={side} focused={focused} />;
  if (panel.view === 'list') {
    return <SidebarList side={side} area={`sidebar.${side}`} panel={panel} focused={focused} />;
  }

  const widget = panel.view === 'page' ? paneWidgetOf(pane) : null;
  if (widget?.name === 'preview') {
    return (
      <div className="sidebar-terminal" data-pane-id={pane.tmuxId}>
        <WidgetPane paneId={pane.tmuxId} widget={widget} />
      </div>
    );
  }
  // The right column draws its pane in the dock's own font; the left one in the grid's.
  const right = side === 'right';
  return (
    // Pinned to the row count the backend sized the pane to.
    <div
      className="sidebar-terminal"
      style={right ? { height: pane.height * dock.lineHeight + 2 * padding } : undefined}
      data-pane-id={pane.tmuxId}
    >
      <TerminalPane
        paneId={pane.tmuxId}
        chrome="none"
        isActive={focused}
        {...(right ? { cellSize: dockCell } : {})}
      />
    </div>
  );
}
