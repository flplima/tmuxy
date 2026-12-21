import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../../machines/app/context';
import type { AppMachineContext } from '../../../../machines/types/context';
import type { MenuEnv } from '../../../../domain/menus/spec';
import type { AppMenuNode as MenuNode, AppMenuSpec as MenuSpec } from '../actions';
import { appMenuSpec } from '../appMenu';

const WEB: MenuEnv = { isDemo: false, isTauri: false, isMac: false };
const MAC_WEB: MenuEnv = { ...WEB, isMac: true };
const MAC: MenuEnv = { ...WEB, isTauri: true, isMac: true };
const LINUX: MenuEnv = { ...WEB, isTauri: true };

const ctx = (overrides: Partial<AppMachineContext> = {}): AppMachineContext => ({
  ...createInitialContext(),
  ...overrides,
});

const find = (spec: MenuSpec, id: string): MenuNode | undefined => {
  for (const node of spec) {
    if ('id' in node && node.id === id) return node;
    if (node.kind === 'submenu') {
      const inner = find(node.children, id);
      if (inner) return inner;
    }
  }
  return undefined;
};

describe('View > Option as Meta menu item', () => {
  it('appears on macOS (web and desktop), reflects optionAsMeta, and greys out when pinned', () => {
    for (const env of [MAC, MAC_WEB]) {
      expect(find(appMenuSpec(ctx(), env), 'view-option-as-meta')).toMatchObject({
        kind: 'checkbox',
        label: 'Option as Meta',
        checked: false,
      });
      expect(
        find(appMenuSpec(ctx({ optionAsMeta: true }), env), 'view-option-as-meta'),
      ).toMatchObject({ checked: true });
    }
    expect(
      find(
        appMenuSpec(ctx({ optionAsMeta: true, pinnedOptions: ['@tmuxy-option-as-meta'] }), MAC),
        'view-option-as-meta',
      ),
    ).toMatchObject({
      checked: true,
      disabled: true,
      label: 'Option as Meta (set in tmuxy.conf)',
    });
    for (const env of [WEB, LINUX]) {
      expect(find(appMenuSpec(ctx(), env), 'view-option-as-meta')).toBeUndefined();
    }
  });
});
