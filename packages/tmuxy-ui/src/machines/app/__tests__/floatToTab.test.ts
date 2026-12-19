/**
 * BreakPane (`pane b`, `prefix !`, or menu "Move to New Tab") on a focused
 * single-pane float converts its window into a real tab by unsetting the
 * float window options and selecting the window. A split inside a float still
 * breaks out with `break-pane -s`.
 */

import { describe, expect, it } from 'vitest';
import { TmuxOp, toTmuxCommand } from '../../../domain/commands';
import { modelPane, modelWindow } from '../../../test/model';
import { recorder, startApp } from '../../../test/app';
import { pid, wid } from '../../../test/wire';

const TAB = wid('@0');
const FLOAT_WIN = wid('@1');
const TILED = pid('%0');
const FLOAT_PANE = pid('%1');
const FLOAT_SPLIT = pid('%2');

const EXPECTED_FLOAT_TO_TAB_COMMANDS = [
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-window-type`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-parent`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-width`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-height`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-drawer`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-bg`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-noheader`,
  `set-option -u -w -t ${FLOAT_WIN} @tmuxy-float-minimized`,
  `select-window -t ${FLOAT_WIN}`,
].join(' \\; ');

function appWithFloat(opts: { focused?: boolean; split?: boolean } = {}) {
  const { focused = true, split = false } = opts;
  const store = recorder();
  const panes = [
    modelPane(TILED, TAB, { active: true }),
    modelPane(FLOAT_PANE, FLOAT_WIN, { active: false }),
    ...(split ? [modelPane(FLOAT_SPLIT, FLOAT_WIN, { active: false, x: 40 })] : []),
  ];
  const actor = startApp({
    actors: { tmuxStoreActor: store.logic },
    context: {
      windows: [
        modelWindow(TAB, 0, { active: true }),
        modelWindow(FLOAT_WIN, 1, {
          windowType: 'float',
          floatParent: TAB,
          floatWidth: 80,
          floatHeight: 24,
        }),
      ],
      panes,
      activeWindowId: TAB,
      activePaneId: TILED,
      floatPanes: {
        [FLOAT_PANE]: { paneId: FLOAT_PANE, parentWindowId: TAB, width: 800, height: 480 },
      },
      keyboardOwner: focused ? { kind: 'float', paneId: FLOAT_PANE } : { kind: 'panes' },
    },
  });
  const commands = () =>
    store.received
      .filter((e) => e.type === 'STORE_DISPATCH')
      .map((e) => (e.wire as string | undefined) ?? toTmuxCommand(e.op as TmuxOp));
  return { actor, commands };
}

describe('BreakPane on a float converts it to a tab', () => {
  it('converts a focused single-pane float on `pane b` (`select-pane -t %1 ; break-pane`)', () => {
    const { actor, commands } = appWithFloat();
    actor.send({
      type: 'SEND_TMUX_COMMAND',
      command: `select-pane -t ${FLOAT_PANE} \\; break-pane`,
    });
    expect(commands()).toEqual([EXPECTED_FLOAT_TO_TAB_COMMANDS]);
  });

  it('converts a focused single-pane float on menu "Move to New Tab" (BreakPane with null paneId)', () => {
    const { actor, commands } = appWithFloat();
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.BreakPane({ paneId: null }) });
    expect(commands()).toEqual([EXPECTED_FLOAT_TO_TAB_COMMANDS]);
  });

  it('converts a single-pane float when BreakPane names its paneId explicitly', () => {
    const { actor, commands } = appWithFloat({ focused: false });
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.BreakPane({ paneId: FLOAT_PANE }) });
    expect(commands()).toEqual([EXPECTED_FLOAT_TO_TAB_COMMANDS]);
  });

  it('breaks out a split pane inside a float with `break-pane -s`', () => {
    const { actor, commands } = appWithFloat({ split: true });
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.BreakPane({ paneId: null }) });
    expect(commands()).toEqual([`break-pane -s ${FLOAT_PANE}`]);
  });

  it('leaves BreakPane unchanged on a normal tiled pane', () => {
    const { actor, commands } = appWithFloat({ focused: false });
    actor.send({ type: 'DISPATCH_OP', op: TmuxOp.BreakPane({ paneId: null }) });
    expect(commands()).toEqual(['break-pane']);
  });
});
