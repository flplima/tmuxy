/**
 * The tmux actor's reads whose whole answer goes back to the app: the
 * plugin inventory and the layout's `text` items. Each is one in-band
 * query; a transport that answers none (a recorded fixture) leaves what
 * the app has. Kept apart from `tmuxActor.ts`, which hands in its own
 * runners.
 */

import { withTransport } from './withTransport';
import { parseInventory, READ_PLUGINS_COMMAND } from '../../domain/plugins';
import { parseTextItems, type TextScopes } from '../../domain/ui/itemValues';
import type { AppMachineEvent } from '../types/events';
import type { PromptRunners } from './promptActions';

export type ReadEvent =
  /** Read the plugin inventory (`@tmuxy-plugins`) and send PLUGINS_RECEIVED. */
  | { type: 'FETCH_PLUGINS' }
  /** Have tmux expand the layout's `text` items (`domain/ui/itemValues.ts`); answered as TEXT_ITEMS_LOADED. */
  | { type: 'FETCH_TEXT_ITEMS'; command: string; ids: TextScopes<string> };

export const isReadEvent = (event: { type: string }): event is ReadEvent =>
  event.type === 'FETCH_PLUGINS' || event.type === 'FETCH_TEXT_ITEMS';

export function runRead(event: ReadEvent, r: PromptRunners): void {
  const [command, answer, logPrefix]: [string, (raw: string) => AppMachineEvent, string] =
    event.type === 'FETCH_PLUGINS'
      ? [
          READ_PLUGINS_COMMAND,
          (raw) => ({ type: 'PLUGINS_RECEIVED', plugins: parseInventory(raw) }),
          'plugins',
        ]
      : [
          event.command,
          (raw) => ({ type: 'TEXT_ITEMS_LOADED', values: parseTextItems(event.ids, raw) }),
          'text items',
        ];
  r.run(
    withTransport((t) => t.query(command)),
    { onSuccess: (raw) => r.parent.send(answer(raw)), logPrefix, silentFail: true },
  );
}
