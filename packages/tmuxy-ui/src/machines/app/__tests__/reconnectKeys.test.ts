/**
 * Keys typed while the channel is down are not dropped by the app: they go
 * on to the transport, which holds them until the stream is back (Q5). The
 * adapter did hold them, but `reconnecting` took no command, so a line typed
 * during an outage never reached it.
 */

import { describe, it, expect } from 'vitest';
import { SimulatedClock } from 'xstate';
import { recorder, startApp } from '../../../test/app';
import { RECONNECT_NOTICE_DELAY_MS } from '../../constants';
import { TmuxOp } from '../../../domain/commands';
import { PaneId } from '../../../domain/ids';

describe('typing through an outage', () => {
  it('a key and an op sent while reconnecting reach the store, noticed or not', () => {
    const store = recorder();
    const sent = store.received;
    const clock = new SimulatedClock();
    const actor = startApp({ actors: { tmuxStoreActor: store.logic }, clock });
    actor.send({ type: 'TMUX_RECONNECTING' });
    const before = sent.length;

    actor.send({ type: 'SEND_TMUX_COMMAND', command: 'send-keys -t %0 -l x' });
    clock.increment(RECONNECT_NOTICE_DELAY_MS);
    expect(actor.getSnapshot().matches({ reconnecting: 'noticed' })).toBe(true);
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.CyclePane({ windowId: null }) });

    expect(sent.slice(before).map((e) => e.type)).toEqual(['STORE_DISPATCH', 'STORE_DISPATCH']);
  });

  it('a pane zoomed while reconnecting is zoomed once the stream is back, not ignored', () => {
    // The panes stay on screen through an outage, so they take what is done
    // to them there: `reconnecting` used to take typed keys but drop a zoom,
    // a tab switch or a copy-mode key, which `idle` took.
    const store = recorder();
    const sent = store.received;
    const actor = startApp({ actors: { tmuxStoreActor: store.logic } });
    actor.send({ type: 'TMUX_RECONNECTING' });
    const before = sent.length;

    actor.send({ type: 'ZOOM_PANE', paneId: PaneId.make('%1') });

    expect(sent.slice(before).map((e) => e.type)).toEqual(['STORE_DISPATCH', 'STORE_DISPATCH']);
  });
});
