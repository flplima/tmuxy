/**
 * Keeps the status line's `text` items expanded: one in-band query for all
 * of them (`textItemsQuery`), for the active pane, asked again when what the
 * client already knows of that pane changes, and on a slow timer for what it
 * does not (a clock, a path changed without a title). The answer lands in
 * the context; nothing waits for it while painting.
 */

import { useEffect, useMemo } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import type { AppMachineContext } from '../../machines/types/context';
import { textFormats, textItemsQuery } from '../../domain/ui/itemValues';
import { STATUS_AREAS, type StatusEntries } from './statusAreas';

/** The slowest a `text` item is refreshed. */
const TEXT_ITEMS_FLOOR_MS = 5000;

/** What the client knows of the active pane: a change in it asks tmux again. */
function activePaneKey(ctx: AppMachineContext): string {
  const pane = ctx.panes.find((p) => p.tmuxId === ctx.activePaneId);
  const window = ctx.windows.find((w) => w.id === ctx.activeWindowId);
  return [
    ctx.sessionName,
    ctx.activeWindowId,
    window?.name,
    ctx.windows.length,
    ctx.activePaneId,
    pane?.command,
    pane?.title,
    pane?.width,
    pane?.height,
    pane?.paneState,
  ].join('\u0000');
}

export function useTextItems(entries: StatusEntries): void {
  const send = useAppSend();
  const paneId = useAppSelector((ctx) => ctx.activePaneId);
  const paneKey = useAppSelector(activePaneKey);
  const formats = useMemo(
    () => textFormats(STATUS_AREAS.flatMap((area) => entries[area])),
    [entries],
  );
  useEffect(() => {
    if (!paneId || formats.length === 0) return;
    const ask = () =>
      send({
        type: 'REFRESH_TEXT_ITEMS',
        command: textItemsQuery(paneId, formats),
        ids: formats.map(([id]) => id),
      });
    ask();
    const timer = setInterval(ask, TEXT_ITEMS_FLOOR_MS);
    return () => clearInterval(timer);
  }, [paneId, paneKey, formats, send]);
}
