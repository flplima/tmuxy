import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../machines/app/context';
import { pid, wid } from '../../../test/wire';
import type { AppMachineContext } from '../../../machines/types/context';
import type { TmuxPane } from '../../../domain/client';
import { EMPTY_UI_LAYOUT, type UiItem, type UiLayout } from '../../../domain/ui/layout';
import type { MenuEnv } from '../../../domain/menus/spec';
import { DEFAULT_UI_LAYOUT } from '../../../domain/ui/defaultLayout';
import {
  isStatusLineShown,
  pickShown,
  shownStatusIds,
  statusAreaEntries,
  type StatusEntries,
} from '../statusAreas';

const WEB: MenuEnv = { isDemo: false, isTauri: false, isMac: false };

/** The defaults with a user's layer over them, as the host resolves one. */
function layout(
  areas: Record<string, readonly string[]> = {},
  items: Record<string, UiItem> = {},
): UiLayout {
  return {
    areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
    items: { ...DEFAULT_UI_LAYOUT.items, ...items },
    pinned: [],
    pinnedAreas: [],
  };
}

const ids = (entries: StatusEntries) => ({
  left: entries['status.left'].map((e) => e.id),
  center: entries['status.center'].map((e) => e.id),
  right: entries['status.right'].map((e) => e.id),
});

function ctx(uiLayout: UiLayout, command = 'bash'): AppMachineContext {
  const pane = { tmuxId: pid('%1'), windowId: wid('@1'), active: true, command } as TmuxPane;
  return {
    ...createInitialContext(),
    activeWindowId: wid('@1'),
    activePaneId: pid('%1'),
    panes: [pane],
    uiLayout,
  };
}

describe('the status line areas', () => {
  it('draw what the defaults place, in order, before and after a host sends a layout', () => {
    const expected = {
      left: ['core.status.hints'],
      center: ['core.status.message'],
      right: ['core.status.inbox', 'core.status.host', 'core.status.session'],
    };
    expect(ids(statusAreaEntries(EMPTY_UI_LAYOUT))).toEqual(expected);
    expect(ids(statusAreaEntries(layout()))).toEqual(expected);
    expect(isStatusLineShown(layout())).toBe(true);
  });

  it('follow a layout that hides, reorders, moves and adds items', () => {
    const clock: UiItem = { kind: 'text', text: '%H:%M' };
    const moved = layout(
      {
        'status.left': ['core.status.session', 'core.status.hints'],
        'status.right': ['user.clock', 'core.status.inbox'],
      },
      { 'user.clock': clock, 'core.status.host': { kind: 'builtin', hidden: true } },
    );
    expect(ids(statusAreaEntries(moved))).toEqual({
      left: ['core.status.session', 'core.status.hints'],
      center: ['core.status.message'],
      right: ['user.clock', 'core.status.inbox'],
    });
  });

  it('draw no line when every area is empty', () => {
    const empty = layout({ 'status.left': [], 'status.center': [], 'status.right': [] });
    expect(isStatusLineShown(empty)).toBe(false);
    expect(isStatusLineShown(layout({ 'status.left': [], 'status.right': [] }))).toBe(true);
  });

  it('leave out an item whose `when` does not hold for the active pane', () => {
    const vim: UiItem = { kind: 'text', text: 'VIM', when: 'pane.command == vim' };
    const withVim = layout(
      { 'status.center': ['user.vim', 'core.status.message'] },
      {
        'user.vim': vim,
      },
    );
    const entries = statusAreaEntries(withVim);
    const inBash = pickShown(entries, shownStatusIds(ctx(withVim), WEB));
    expect(ids(inBash).center).toEqual(['core.status.message']);
    const inVim = pickShown(entries, shownStatusIds(ctx(withVim, 'vim'), WEB));
    expect(ids(inVim).center).toEqual(['user.vim', 'core.status.message']);
  });
});
