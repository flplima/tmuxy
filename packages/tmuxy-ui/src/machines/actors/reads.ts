/**
 * The tmux actor's reads whose whole answer goes back to the app: the
 * plugin inventory, the layout's `text` items and the panes a sidebar panel
 * swaps between. Each is one in-band
 * query; a transport that answers none (a recorded fixture) leaves what
 * the app has. Kept apart from `tmuxActor.ts`, which hands in its own
 * runners.
 */

import { withTransport } from './withTransport';
import { parseInventory, READ_PLUGINS_COMMAND } from '../../domain/plugins';
import { parseTextItems, type TextScopes } from '../../domain/ui/itemValues';
import { PANEL_PANES_QUERY, parsePanelPanes } from '../../domain/ui/panels';
import type { SidebarSide } from '../types/domain';
import type { AppMachineEvent } from '../types/events';
import type { PromptRunners } from './promptActions';

export type ReadEvent =
  /** Read the plugin inventory (`@tmuxy-plugins`) and send PLUGINS_RECEIVED. */
  | { type: 'FETCH_PLUGINS' }
  /** Have tmux expand the layout's `text` items (`domain/ui/itemValues.ts`); answered as TEXT_ITEMS_LOADED. */
  | { type: 'FETCH_TEXT_ITEMS'; command: string; ids: TextScopes<string> }
  /** Read every pane's `@tmuxy-panel` (`domain/ui/panels.ts`); answered as PANEL_PANES_LOADED. */
  | { type: 'FETCH_PANEL_PANES'; side: SidebarSide; panelId: string };

const READS: ReadonlySet<string> = new Set([
  'FETCH_PLUGINS',
  'FETCH_TEXT_ITEMS',
  'FETCH_PANEL_PANES',
]);

export const isReadEvent = (event: { type: string }): event is ReadEvent => READS.has(event.type);

type Read = [command: string, answer: (raw: string) => AppMachineEvent, logPrefix: string];

function readOf(event: ReadEvent): Read {
  switch (event.type) {
    case 'FETCH_PLUGINS':
      return [
        READ_PLUGINS_COMMAND,
        (raw) => ({ type: 'PLUGINS_RECEIVED', plugins: parseInventory(raw) }),
        'plugins',
      ];
    case 'FETCH_TEXT_ITEMS':
      return [
        event.command,
        (raw) => ({ type: 'TEXT_ITEMS_LOADED', values: parseTextItems(event.ids, raw) }),
        'text items',
      ];
    case 'FETCH_PANEL_PANES':
      return [
        PANEL_PANES_QUERY,
        (raw) => ({
          type: 'PANEL_PANES_LOADED',
          side: event.side,
          panelId: event.panelId,
          rows: parsePanelPanes(raw),
        }),
        'panel panes',
      ];
  }
}

export function runRead(event: ReadEvent, r: PromptRunners): void {
  const [command, answer, logPrefix] = readOf(event);
  r.run(
    withTransport((t) => t.query(command)),
    { onSuccess: (raw) => r.parent.send(answer(raw)), logPrefix, silentFail: true },
  );
}
