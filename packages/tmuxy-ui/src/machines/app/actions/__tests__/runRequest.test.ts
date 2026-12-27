import { describe, expect, it } from 'vitest';
import { pid } from '../../../../test/wire';
import { TmuxOp } from '../../../../domain/commands';
import { parseRunRequest, runRequestEvents, takeRunRequest } from '../runRequest';
import { actionRun } from '../../../actionRuns';
import { actionDef, CORE_ACTIONS, type CoreActionId } from '../../../../domain/actions/registry';

/** What `tmuxy ui run` sets the focus request to (`ui_layout::run_request`). */
function request(body: object): string {
  const json = JSON.stringify({ paneId: null, args: {}, stamp: '1', ...body });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return `run:${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

describe('a run request from `tmuxy ui run`', () => {
  it('runs a client-only action as its menu entry does', () => {
    const parsed = parseRunRequest(request({ action: 'core.overview.toggle' }));
    expect(parsed && runRequestEvents(parsed)).toEqual([{ type: 'TOGGLE_TAB_OVERVIEW' }]);
  });

  it('runs an op on the pane it names, picked first, with its args', () => {
    const parsed = parseRunRequest(
      request({ action: 'core.layout.select', paneId: '%3', args: { layout: 'tiled' } }),
    );
    expect(parsed && runRequestEvents(parsed)).toEqual([
      { type: 'SELECT_PANE', paneId: pid('%3') },
      { type: 'DISPATCH_OP', op: TmuxOp.SelectLayout({ layout: 'tiled' }) },
    ]);
  });

  it('runs a plugin action, and says when an action needs its menu', () => {
    const plugin = parseRunRequest(request({ action: 'notes.open', paneId: '%1' }));
    expect(plugin && runRequestEvents(plugin)).toEqual([
      { type: 'PLUGIN_ACTION', plugin: 'notes', action: 'open', paneId: pid('%1') },
    ]);
    const local = parseRunRequest(request({ action: 'core.session.kill' }));
    expect(local && runRequestEvents(local)).toMatchObject([{ type: 'NOTIFY', kind: 'error' }]);
  });

  it('runs each request once, and refuses what does not decode', () => {
    const value = request({ action: 'core.font.bigger', stamp: '42' });
    expect(takeRunRequest(value)).toEqual([{ type: 'INCREASE_FONT_SIZE' }]);
    expect(takeRunRequest(value)).toEqual([]);
    expect(parseRunRequest('run:not-json')).toBeNull();
    expect(parseRunRequest('left')).toBeNull();
  });

  it('refuses an action that sends into a pane or changes the send question, and says so', () => {
    for (const action of [
      'core.send-ask.toggle',
      'core.pane.paste',
      'core.pane.clear',
      'core.preview.call',
      'core.preview.close',
    ]) {
      const parsed = parseRunRequest(request({ action, paneId: '%3' }));
      expect(parsed && runRequestEvents(parsed)).toEqual([
        { type: 'NOTIFY', text: expect.stringContaining(action), kind: 'error' },
      ]);
    }
  });

  it('marks every action whose run types, pastes or sends keys into a pane', () => {
    const intoPane = new Set([
      'SendKeys',
      'SendText',
      'PasteText',
      'PasteBuffer',
      'ClearPane',
      'InterruptOrEof',
      'SendPreviewLine',
      'SendMouse',
      'AnswerAsk',
      'AnswerOffer',
    ]);
    for (const id of Object.keys(CORE_ACTIONS) as CoreActionId[]) {
      const run = actionRun(id, { paneId: pid('%3') });
      const op =
        run.kind === 'op'
          ? run.op
          : run.kind === 'event' && run.event.type === 'DISPATCH_OP'
            ? run.event.op
            : null;
      if (op && intoPane.has(op._tag)) expect([id, actionDef(id).input]).toEqual([id, true]);
    }
  });
});
