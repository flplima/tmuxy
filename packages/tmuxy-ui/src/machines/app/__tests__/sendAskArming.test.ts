/**
 * A send question that appears while the user types in its pane is not
 * answered by the keys already on their way. For SEND_ASK_ARM_MS after it
 * first shows, every key but Escape is taken and does nothing, and a held
 * key (auto-repeat) never answers. Escape declines at once. The clock is
 * the machine's, simulated, so the window is exact.
 */

import { describe, it, expect } from 'vitest';
import { SimulatedClock } from 'xstate';
import { pid, wid } from '../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import { recorder, startApp } from '../../../test/app';
import { encodeBase64Text } from '../../../domain/base64';
import { SEND_ASK_ARM_MS } from '../../../domain/paneAsk';

const TAB = wid('@1');
const PANE = pid('%1');

const sendAsk = (token: string) =>
  encodeBase64Text(JSON.stringify({ token, caller: 'claude', keys: ['rm -rf ~/work', 'Enter'] }));

const session = (paneAsk: string | null) =>
  modelUpdate(
    [modelPane(PANE, TAB, { width: 80, height: 23, y: 1, active: true, paneAsk })],
    [modelWindow(TAB, 0, { active: true })],
    { paneId: PANE, windowId: TAB },
  );

function asked(token = '%1-9-1') {
  const tmux = recorder();
  const clock = new SimulatedClock();
  const actor = startApp({ actors: { tmuxActor: tmux.logic }, clock });
  actor.send(session(sendAsk(token)));
  const answers = () => tmux.ops().flatMap((op) => (op._tag === 'AnswerAsk' ? [op.answer] : []));
  const key = (k: string, repeat = false) =>
    actor.send({ type: 'ASK_KEY', paneId: PANE, key: k, repeat });
  return { actor, clock, answers, key };
}

describe('a send question new on a pane', () => {
  it('ignores Enter and digits until it has been up SEND_ASK_ARM_MS, then Enter answers yes', () => {
    const { clock, answers, key } = asked();
    key('Enter');
    key('2');
    clock.increment(SEND_ASK_ARM_MS - 1);
    key('Enter');
    expect(answers()).toEqual([]);

    clock.increment(1);
    key('Enter');
    // Yes stays the default: the digit typed in the window moved nothing.
    expect(answers()).toEqual(['yes']);
  });

  it('declines on Escape at once', () => {
    const { answers, key } = asked();
    key('Escape');
    expect(answers()).toEqual(['no']);
  });

  it('is never answered by a held Enter, armed or not', () => {
    const { clock, answers, key } = asked();
    clock.increment(SEND_ASK_ARM_MS);
    key('Enter', true);
    expect(answers()).toEqual([]);
    key('Enter');
    expect(answers()).toEqual(['yes']);
  });

  it('is not allowed by Cmd+Enter before it is armed', () => {
    const { actor, clock, answers } = asked();
    actor.send({ type: 'ANSWER_VISIBLE_ASKS', answer: 'yes' });
    expect(answers()).toEqual([]);
    clock.increment(SEND_ASK_ARM_MS);
    actor.send({ type: 'ANSWER_VISIBLE_ASKS', answer: 'yes' });
    expect(answers()).toEqual(['yes']);
  });

  it('starts its own window when a new question replaces an armed one', () => {
    const { actor, clock, answers, key } = asked('%1-9-1');
    clock.increment(SEND_ASK_ARM_MS);
    actor.send(session(sendAsk('%1-9-2')));
    key('Enter');
    expect(answers()).toEqual([]);
    clock.increment(SEND_ASK_ARM_MS);
    key('Enter');
    expect(answers()).toEqual(['yes']);
  });
});
