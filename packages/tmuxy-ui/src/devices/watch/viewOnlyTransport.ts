/**
 * The web transport with its hands tied: what only reads goes to the server,
 * and everything else is answered here as done. So the app can run as it is
 * and still change nothing, whatever it sends by itself.
 *
 * The viewport is left out too: under the default size policy a watch that
 * reported one would shrink the session for every other client.
 */
import { Effect, Layer } from 'effect';
import type { BackendCall, CommandName } from '../../domain/backendCalls';
import { HttpAdapter } from '../../infra/transport/drivers/HttpAdapter';
import { makeSequencedTransport } from '../../infra/transport/stateFeed';
import { TmuxTransport } from '../../infra/transport/TmuxTransport';

const READS: ReadonlySet<CommandName> = new Set<CommandName>([
  'query_tmux',
  'get_scrollback_cells',
  'get_prompt_marks',
  'get_last_command_output',
  'read_preview',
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
    if (call.cmd === 'get_initial_state') {
      return send({ ...call, args: {} } as unknown as BackendCall, actionId, ordered);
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
