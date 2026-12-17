import { useMemo, type CSSProperties } from 'react';
import { TerminalPane } from './TerminalPane';
import { PaneHeader } from '../PaneHeader';
import { useAppSelector, usePane } from '../../machines/appHooks';
import { selectGridCellFont } from '../../machines/selectors/layout';
import { selectPaneHoldsKeyboard } from '../../machines/selectors/keyboard';
import { mirrorCell, mirrorScale } from '../../domain/paneMirror';
import { gridFontStyle } from '../../infra/fontSizeManager';
import { cellMetricsStyle } from '../../infra/dom/cellMetrics';
import type { PaneId } from '../../domain/ids';

interface MirrorPaneProps {
  /** The stand-in: the pane whose box this is. */
  paneId: PaneId;
  /** The pane drawn in it (`@tmuxy-pane-mirror`). */
  sourceId: PaneId;
}

/**
 * A stand-in pane's box drawing its source's screen (domain/paneMirror.ts):
 * the stand-in's own header, then the source's terminal laid out in a cell
 * scaled down until its whole grid fits, anchored top-left. The source's
 * `TerminalPane` does the drawing and takes the mouse, so content, cursor,
 * selection, copy mode, scrollback and images are its own, and every pixel
 * it turns into a cell is counted in the scaled cell. Keys reach the source
 * through the key target (`selectKeyTarget`), a click selects the stand-in
 * (`layout_selectPane`).
 */
export function MirrorPane({ paneId, sourceId }: MirrorPaneProps) {
  const standIn = usePane(paneId);
  const source = usePane(sourceId);
  const grid = useAppSelector(selectGridCellFont);
  const holdsKeyboard = useAppSelector((ctx) => selectPaneHoldsKeyboard(ctx, paneId));
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const slot = { cols: standIn?.width ?? 0, rows: standIn?.height ?? 0 };
  const drawn = { cols: source?.width ?? 0, rows: source?.height ?? 0 };
  const scale = mirrorScale(slot, drawn);
  const cell = mirrorCell(grid, scale, dpr);
  const cellSize = useMemo(
    () => ({ width: cell.cellWidth, height: cell.lineHeight }),
    [cell.cellWidth, cell.lineHeight],
  );

  if (!standIn || !source) return null;

  const gridStyle = {
    ...gridFontStyle(cell.fontSize),
    '--line-height-terminal': `${cell.lineHeight}px`,
    ...cellMetricsStyle(cell),
    width: drawn.cols * cell.cellWidth,
    height: drawn.rows * cell.lineHeight,
  } as CSSProperties;

  return (
    <div
      className="pane-wrapper pane-mirror"
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      role="group"
      aria-label={`Pane ${paneId}: ${standIn.command}`}
      aria-roledescription="terminal pane"
      data-pane-id={paneId}
      data-mirror-of={sourceId}
      data-mirror-scale={scale}
      tabIndex={-1}
    >
      <PaneHeader paneId={paneId} />
      <div className="pane-content pane-mirror-body">
        <div className="pane-mirror-grid" style={gridStyle}>
          <TerminalPane
            paneId={sourceId}
            chrome="none"
            isActive={holdsKeyboard}
            cellSize={cellSize}
          />
        </div>
      </div>
    </div>
  );
}
