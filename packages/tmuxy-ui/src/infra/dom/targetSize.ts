import {
  STATUS_BAR_HEIGHT,
  TMUX_STATUS_BAR_HEIGHT,
  CONTAINER_PADDING_X,
  CONTAINER_PADDING_BOTTOM,
} from '../../constants/layout';
import { wholeCells } from '../../domain/cellGeometry';

/**
 * The cols/rows that fit the available space: the content box of
 * .pane-container when measured (its padding is the grid's margin), else the
 * window minus the bars. With several clients attached the server takes the
 * minimum across them, as tmux does.
 */
export function calculateTargetSize(
  charWidth: number,
  charHeight: number,
  containerWidth?: number,
  containerHeight?: number,
): { cols: number; rows: number } {
  const availableWidth =
    containerWidth != null ? containerWidth : window.innerWidth - CONTAINER_PADDING_X * 2;
  const availableHeight =
    containerHeight != null
      ? containerHeight
      : window.innerHeight - STATUS_BAR_HEIGHT - TMUX_STATUS_BAR_HEIGHT - CONTAINER_PADDING_BOTTOM;

  const cols = wholeCells(availableWidth, charWidth);
  const rows = wholeCells(availableHeight, charHeight);

  return { cols: Math.max(10, cols), rows: Math.max(5, rows) };
}
