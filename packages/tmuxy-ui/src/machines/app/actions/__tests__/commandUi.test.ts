import { describe, expect, it } from 'vitest';
import { pid, wid } from '../../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../../test/model';
import { recorder, startApp } from '../../../../test/app';
import { TmuxOp } from '../../../../domain/commands';
import { fillTemplate } from '../commandUi';

describe('fillTemplate & command prompt expansion', () => {
  it('escapes leading tilde, shell/tmux metacharacters, and C0/C1 controls inside %%% templates', () => {
    expect(fillTemplate('rename-window -- "%%%"', '~root/dir')).toBe(
      'rename-window -- "\\176root/dir"',
    );
    expect(fillTemplate('rename-window -- "%%%"', 'a"b\\c$d`e\nf\rg\u009b201~')).toBe(
      'rename-window -- "a\\"b\\\\c\\$d\\`e\\012f\\015g\\302\\233201~"',
    );
  });

  it("leaves dollar replacement patterns ($&, $$, $') literal when expanding #W and #S", () => {
    const actor = startApp();
    actor.send(
      modelUpdate(
        [modelPane(pid('%1'), wid('@1'), { height: 23, y: 1, active: true })],
        [modelWindow(wid('@1'), 0, { name: "win-$&-$'", active: true })],
        { paneId: pid('%1'), windowId: wid('@1') },
        { sessionName: 'sess-$&-$$' },
      ),
    );
    actor.send({
      type: 'OPEN_COMMAND_PROMPT',
      prompt: '(#S/#W):',
      initial: '#W in #S',
      template: 'rename-window -- "%%%"',
    });
    const mode = actor.getSnapshot().context.commandMode;
    expect(mode?.prompt).toBe("(sess-$&-$$/win-$&-$'):");
    expect(mode?.input).toBe("win-$&-$' in sess-$&-$$");
    actor.stop();
  });
});

/**
 * View > Customize… (`core.customize.toggle`): the session's Customize pane
 * is selected when there is one, or one is opened in a new tab, split from
 * the pane the user is in.
 */
describe('opening Customize', () => {
  const TABS = [modelWindow(wid('@1'), 0, { active: true }), modelWindow(wid('@2'), 1)];
  const at = { paneId: pid('%1'), windowId: wid('@1') };
  const shell = modelPane(pid('%1'), wid('@1'), { height: 23, y: 1, active: true });

  function opened(panes: ReturnType<typeof modelPane>[]) {
    const tmux = recorder();
    const actor = startApp({ actors: { tmuxActor: tmux.logic, tmuxStoreActor: tmux.logic } });
    actor.send(modelUpdate(panes, TABS, at));
    tmux.received.length = 0;
    actor.send({ type: 'OPEN_CUSTOMIZE' });
    actor.stop();
    return tmux.ops();
  }

  it('opens one in a new tab when the session has none', () => {
    const ops = opened([shell]);
    expect(ops).toEqual([TmuxOp.OpenCustomize({ splitFrom: pid('%1') })]);
  });

  it('selects the one there is, in its own tab, and opens no second', () => {
    const customize = modelPane(pid('%2'), wid('@2'), {
      height: 23,
      y: 1,
      paneWidget: 'customize',
    });
    const ops = opened([shell, customize]);
    expect(ops.some((op) => op._tag === 'OpenCustomize')).toBe(false);
    expect(ops.map((op) => op._tag)).toContain('SelectPane');
  });
});
