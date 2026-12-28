/**
 * Keeps the layout's `text` items expanded: one in-band query for all of
 * them (`textItemsQuery`), each for its scope. The status line's and the top
 * bar's are expanded for the active pane, a tab's and an overview card's for
 * every tab, a pane header's for every pane. It is asked again when what the
 * client already knows of those changes, and on a slow timer for what it
 * does not (a clock, a path changed without a title). The answer lands in
 * the context; nothing waits for it while painting.
 */

import { useEffect, useMemo } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import type { AppMachineContext } from '../../machines/types/context';
import type { TmuxPane } from '../../domain/client';
import type { UiAreaEntry } from '../../domain/ui/layout';
import { textFormats, textItemsQuery, type TextScopes } from '../../domain/ui/itemValues';
import {
  areaEntries,
  OVERVIEW_AREAS,
  PANE_HEADER_AREAS,
  TAB_AREAS,
  TOPBAR_AREAS,
} from '../bars/areas';
import { STATUS_AREAS, type StatusEntries } from './statusAreas';

/** The slowest a `text` item is refreshed. */
const TEXT_ITEMS_FLOOR_MS = 5000;

const TAB_SCOPED = [...TAB_AREAS, ...OVERVIEW_AREAS] as const;

const paneKey = (pane: TmuxPane | undefined) =>
  [pane?.tmuxId, pane?.command, pane?.title, pane?.width, pane?.height, pane?.paneState].join(
    '\u0001',
  );

/** What the client knows of the active pane: a change in it asks tmux again. */
function activePaneKey(ctx: AppMachineContext): string {
  const pane = ctx.panes.find((p) => p.tmuxId === ctx.activePaneId);
  const window = ctx.windows.find((w) => w.id === ctx.activeWindowId);
  return [
    ctx.sessionName,
    ctx.activeWindowId,
    window?.name,
    ctx.windows.length,
    paneKey(pane),
  ].join('\u0000');
}

/** What the client knows of every tab and pane, for the items drawn per tab or pane. */
export function everyPaneKey(ctx: AppMachineContext): string {
  const tabs = ctx.windows.map((w) =>
    [w.id, w.name, w.zoomed, w.layoutName, JSON.stringify(w.tabState)].join('\u0001'),
  );
  return [activePaneKey(ctx), ...tabs, ...ctx.panes.map(paneKey)].join('\u0000');
}

const flat = (entries: Readonly<Record<string, readonly UiAreaEntry[]>>) =>
  Object.values(entries).flat();

export function useTextItems(status: StatusEntries): void {
  const send = useAppSend();
  const paneId = useAppSelector((ctx) => ctx.activePaneId);
  const layout = useAppSelector((ctx) => ctx.uiLayout);
  const formats = useMemo(
    () => ({
      active: textFormats([
        ...STATUS_AREAS.flatMap((area) => status[area]),
        ...flat(areaEntries(layout, TOPBAR_AREAS)),
      ]),
      tab: textFormats(flat(areaEntries(layout, TAB_SCOPED))),
      pane: textFormats(flat(areaEntries(layout, PANE_HEADER_AREAS))),
    }),
    [status, layout],
  );
  const scoped = formats.tab.length + formats.pane.length > 0;
  const key = useAppSelector((ctx) => (scoped ? everyPaneKey(ctx) : activePaneKey(ctx)));
  useEffect(() => {
    if (!paneId || formats.active.length + formats.tab.length + formats.pane.length === 0) return;
    const ids: TextScopes<string> = {
      active: formats.active.map(([id]) => id),
      tab: formats.tab.map(([id]) => id),
      pane: formats.pane.map(([id]) => id),
    };
    const ask = () =>
      send({ type: 'REFRESH_TEXT_ITEMS', command: textItemsQuery(paneId, formats), ids });
    ask();
    const timer = setInterval(ask, TEXT_ITEMS_FLOOR_MS);
    return () => clearInterval(timer);
  }, [paneId, key, formats, send]);
}
