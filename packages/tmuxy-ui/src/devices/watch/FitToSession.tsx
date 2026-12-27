import { useEffect } from 'react';
import {
  CONTAINER_PADDING_BOTTOM,
  CONTAINER_PADDING_X,
  STATUS_BAR_HEIGHT,
  TMUX_STATUS_BAR_HEIGHT,
} from '../../constants/layout';
import { useAppSelector } from '../../machines/appHooks';
import { selectGridSlack } from '../../machines/selectors/panesAndSidebars';
import type { PageFit } from './fitPage';

/** Gives the app the room its session's grid takes, and the page the app's size. */
export function FitToSession({ page }: { page: PageFit }) {
  const cols = useAppSelector((ctx) => ctx.totalWidth);
  const rows = useAppSelector((ctx) => ctx.totalHeight);
  const charWidth = useAppSelector((ctx) => ctx.charWidth);
  const charHeight = useAppSelector((ctx) => ctx.charHeight);
  const slack = useAppSelector(selectGridSlack);
  const width = Math.ceil(cols * charWidth + slack.width) + 2 * CONTAINER_PADDING_X;
  const height =
    STATUS_BAR_HEIGHT +
    Math.ceil(rows * charHeight + slack.height) +
    CONTAINER_PADDING_BOTTOM +
    TMUX_STATUS_BAR_HEIGHT;
  useEffect(() => {
    if (cols > 0 && rows > 0) page.fit({ width, height });
  }, [page, cols, rows, width, height]);
  return null;
}
