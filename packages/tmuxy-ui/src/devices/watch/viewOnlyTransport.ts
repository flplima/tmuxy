/**
 * The web transport with its hands tied: what only reads goes to the server,
 * and everything else is answered here as done. So the app can run as it is
 * and still change nothing, whatever it sends by itself.
 *
 * The one thing it asks for is its size, a phone's 80x24 whatever the app
 * measured: the app is laid out to fit the session, so what it measures is
 * only the size the session already has.
 */
import { Effect, Layer } from 'effect';
import { backendCall, type CommandName } from '../../domain/backendCalls';
import { PHONE_COLS, PHONE_ROWS } from '../../infra/dom/phoneLayout';
import { HttpAdapter } from '../../infra/transport/drivers/HttpAdapter';
import { makeSequencedTransport } from '../../infra/transport/stateFeed';
import { TmuxTransport } from '../../infra/transport/TmuxTransport';

const WATCH_GRID = { cols: PHONE_COLS, rows: PHONE_ROWS };

const READS: ReadonlySet<CommandName> = new Set<CommandName>([
  'query_tmux',
  'get_scrollback_cells',
  'get_prompt_marks',
  'get_last_command_output',
  'read_preview',
  'read_preview_data',
  'pane_methods',
  'get_theme_settings',
  'get_themes_list',
  'list_profiles',
  'list_git_worktrees',
  'list_snapshots',
  'get_trace_settings',
  'own_tmux_offer',
]);

type Send = HttpAdapter['send'];

export function viewOnly(send: Send): Send {
  return (call, actionId, ordered) => {
    if (call.cmd === 'get_initial_state' || call.cmd === 'set_client_size') {
      return send(backendCall(call.cmd, WATCH_GRID), actionId, ordered);
    }
    return READS.has(call.cmd) ? send(call, actionId, ordered) : Promise.resolve(null);
  };
}

function viewOnlyAdapter(): HttpAdapter {
  const adapter = new HttpAdapter();
  adapter.send = viewOnly(adapter.send.bind(adapter));
  return adapter;
}

export const ViewOnlyTransportLive = Layer.scoped(
  TmuxTransport,
  Effect.suspend(() => makeSequencedTransport(viewOnlyAdapter(), { latestPerFrame: true })),
);
