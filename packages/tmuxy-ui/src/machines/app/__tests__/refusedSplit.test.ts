/**
 * tmux refuses a split it has no room for with a notice on the stream, not
 * in the answer to the op: a `run_tmux_command` resolves null. The notice
 * reaches the store, which drops the split's placeholder at once instead of
 * holding it until the stale sweep.
 */

import { describe, it, expect, vi } from 'vitest';
import { createTmuxStoreActor } from '../../actors/tmuxStoreActor';
import { makeTmuxStore } from '../../../infra/store/TmuxStore';
import { TmuxOp } from '../../../domain/commands';
import { fakeTransport } from '../../../test/transport';
import { startApp } from '../../../test/app';
import { wireSession } from '../../../test/wire';

describe('a split tmux refuses', () => {
  it('loses its placeholder pane as soon as the refusal arrives', async () => {
    const transport = fakeTransport();
    const store = makeTmuxStore();
    const tmuxStoreActor = createTmuxStoreActor(store, transport.runtime);
    const actor = startApp({ actors: { tmuxStoreActor } });
    actor.send({ type: 'TMUX_STATE_UPDATE', state: wireSession() });

    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.Split({ direction: 'vertical' }) });
    await vi.waitFor(() => expect(store.getModel().ops[0]?.status).toBe('awaiting-confirm'));
    expect(store.getModel().derived.panes).toHaveLength(2);

    actor.send({ type: 'TMUX_ERROR', error: 'no space for new pane' });
    expect(store.getModel().ops).toEqual([]);
    expect(store.getModel().derived.panes).toHaveLength(1);
  });
});
