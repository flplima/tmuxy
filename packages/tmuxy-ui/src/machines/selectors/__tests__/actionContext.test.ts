import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../app/context';
import type { AppMachineContext } from '../../types/context';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { actionContext, type ClientEnv } from '../actionContext';
import { evaluateWhen } from '../../../domain/actions/when';

const LINUX_DESKTOP: ClientEnv = { isTauri: true, platform: 'linux' };
const MAC_WEB: ClientEnv = { isTauri: false, platform: 'macos' };

function ctx(overrides: Partial<AppMachineContext> = {}): AppMachineContext {
  return {
    ...createInitialContext(),
    sessionName: 'work',
    activeWindowId: wid('@1'),
    activePaneId: pid('%1'),
    windows: [
      modelWindow(wid('@1'), 1, { name: 'code', active: true, zoomed: true }),
      modelWindow(wid('@2'), 2, { name: 'logs' }),
      modelWindow(wid('@9'), 9, { name: 'float', windowType: 'float' }),
    ],
    panes: [
      modelPane(pid('%1'), wid('@1'), { active: true, command: 'nvim', paneState: 'working' }),
      modelPane(pid('%2'), wid('@1'), { command: 'bash', selectionPresent: true }),
      modelPane(pid('%3'), wid('@2'), { active: true, paneWidget: 'preview' }),
      modelPane(pid('%9'), wid('@9'), { active: true }),
    ],
    ...overrides,
  };
}

describe('actionContext', () => {
  it('describes the active pane and tab when no scope is given', () => {
    const keys = actionContext(ctx(), LINUX_DESKTOP);
    expect(keys).toMatchObject({
      platform: 'linux',
      desktop: 'true',
      web: 'false',
      phone: 'false',
      'session.name': 'work',
      'pane.command': 'nvim',
      'pane.state': 'working',
      'pane.widget': '',
      'pane.zoomed': 'true',
      'pane.float': 'false',
      'tab.active': 'true',
      'tab.zoomed': 'true',
      'tab.panes': '2',
      'tab.name': 'code',
      selection: 'false',
    });
  });

  it('describes the pane and tab given, and the tab a pane is in', () => {
    const inactive = actionContext(ctx(), LINUX_DESKTOP, { paneId: pid('%2') });
    expect(inactive['pane.command']).toBe('bash');
    // tmux zooms the window's active pane, not this one.
    expect(inactive['pane.zoomed']).toBe('false');
    expect(inactive.selection).toBe('true');

    const other = actionContext(ctx(), LINUX_DESKTOP, { paneId: pid('%3') });
    expect(other).toMatchObject({
      'pane.widget': 'preview',
      'tab.name': 'logs',
      'tab.active': 'false',
      'tab.panes': '1',
    });

    const tab = actionContext(ctx(), LINUX_DESKTOP, { windowId: wid('@2') });
    expect(tab['tab.name']).toBe('logs');
    expect(actionContext(ctx(), LINUX_DESKTOP, { paneId: pid('%9') })['pane.float']).toBe('true');
  });

  it('names the client: the phone layout over the host it runs in', () => {
    expect(actionContext(ctx(), MAC_WEB)).toMatchObject({ platform: 'macos', web: 'true' });
    expect(actionContext(ctx({ phoneLayout: true }), MAC_WEB)).toMatchObject({
      phone: 'true',
      web: 'false',
      desktop: 'false',
    });
  });

  it('holds the sidebars, plugins, options and the DOM selection', () => {
    const base = ctx();
    const keys = actionContext(
      {
        ...base,
        sidebars: { ...base.sidebars, left: { ...base.sidebars.left, open: true } },
        plugins: [{ name: 'notes', actions: [], linkHosts: [], textLinks: false, guards: [] }],
        themeName: 'dracula',
        cursorBlink: false,
        smoothCursor: true,
        optionAsMeta: true,
      },
      LINUX_DESKTOP,
      {},
      { selection: true },
    );
    expect(keys).toMatchObject({
      'sidebar.left.open': 'true',
      'sidebar.right.open': 'false',
      'plugin.notes': 'true',
      'option.theme': 'dracula',
      'option.cursor-blink': 'off',
      'option.smooth-cursor': 'on',
      'option.option-as-meta': 'on',
      selection: 'true',
    });
    expect(keys['plugin.other']).toBeUndefined();
  });

  it('leaves the pane and tab keys out when the scope names nothing there', () => {
    const keys = actionContext(ctx({ panes: [], windows: [] }), LINUX_DESKTOP);
    expect(keys['pane.command']).toBeUndefined();
    expect(keys['tab.name']).toBeUndefined();
  });

  it('is what the registry’s conditions read', () => {
    const when = (expr: string, env: ClientEnv) => evaluateWhen(expr, actionContext(ctx(), env));
    expect(when('desktop && platform != macos', LINUX_DESKTOP)).toBe(true);
    expect(when('desktop && platform == macos', MAC_WEB)).toBe(false);
    expect(when('pane.command =~ /vim$/ && tab.panes == 2', LINUX_DESKTOP)).toBe(true);
  });
});
