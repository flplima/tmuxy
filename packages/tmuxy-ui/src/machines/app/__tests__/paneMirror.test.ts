/**
 * A stand-in pane drawing another (`@tmuxy-pane-mirror`) in the running
 * machine: typed keys and copy mode go to the source, a click on the
 * source's drawing selects the stand-in and stays on its tab, and the
 * source's `hidden` window is no tab.
 */

import { describe, it, expect } from 'vitest';
import { createActor, fromCallback, type EventObject } from 'xstate';
import { appMachine } from '../appMachine';
import { pid, wid } from '../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import type { KeyboardActorInput } from '../../actors/keyboardActor';
import { stripTabs } from '../../../domain/windows';
import { TmuxOp } from '../../../domain/commands';

const TAB = wid('@0');
const PARKED = wid('@3');
const STAND_IN = pid('%9');
const SOURCE = pid('%5');

const tab = modelWindow(TAB, 0, { active: true, name: 'work' });
const parked = modelWindow(PARKED, 3, { windowType: 'hidden', name: 'parked' });
const standIn = (mirror: boolean) =>
  modelPane(STAND_IN, TAB, { active: true, command: 'sleep', paneMirror: mirror ? SOURCE : null });
const source = modelPane(SOURCE, PARKED, { active: true, command: 'htop', width: 160, height: 48 });
const active = { paneId: STAND_IN, windowId: TAB };

function startApp() {
  let view: KeyboardActorInput['keys'] | null = null;
  const keyboardActor = fromCallback<EventObject, KeyboardActorInput>(({ input }) => {
    view = input.keys;
    return () => {};
  });
  const actor = createActor(appMachine.provide({ actors: { keyboardActor } })).start();
  actor.send({ type: 'TMUX_CONNECTED' });
  return { actor, keys: () => view!.get() };
}

describe('a pane mirror', () => {
  it('types into the source, selects the stand-in, reads as the source and hides its window', () => {
    const { actor, keys } = startApp();
    actor.send(modelUpdate([standIn(true), source], [tab, parked], active));

    expect(keys().target).toBe(SOURCE);
    // The hidden input is marked with the stand-in: its text goes on to the source.
    expect(keys().throughMirror(STAND_IN)).toBe(SOURCE);
    expect(keys().focusPaneId).toBe(SOURCE);
    expect(stripTabs(actor.getSnapshot().context.windows).map((w) => w.id)).toEqual([TAB]);
    const shown = actor.getSnapshot().context.panes.find((p) => p.tmuxId === STAND_IN);
    expect(shown?.command).toBe('htop');

    // A click on the drawing is a click on the source's terminal.
    actor.send({ type: 'SELECT_PANE', paneId: SOURCE });
    expect(actor.getSnapshot().context.activeWindowId).toBe(TAB);
    expect(actor.getSnapshot().context.activePaneId).toBe(STAND_IN);

    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.EnterCopyMode({ paneId: null }) });
    expect(Object.keys(actor.getSnapshot().context.copyModeStates)).toEqual([SOURCE]);

    // The tag unset: the stand-in is itself again.
    actor.send(modelUpdate([standIn(false), source], [tab, parked], active));
    expect(keys().target).toBe(STAND_IN);
    expect(keys().throughMirror(STAND_IN)).toBe(STAND_IN);
    actor.stop();
  });
});
