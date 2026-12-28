/**
 * The inventory as the client reads it from `@tmuxy-plugins`: what the
 * server's `plugins::inventory` writes parses, and anything else (a name a
 * command line could not carry, a broken option) is dropped, never shown.
 */

import { describe, it, expect } from 'vitest';
import {
  guardedCloses,
  parseInventory,
  pluginMenuEntries,
  ruleHolds,
  type PluginInfo,
} from '../plugins';

const b64 = (value: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes));
};

describe('parseInventory', () => {
  it('reads what the server writes, titles in any script', () => {
    const plugins = parseInventory(
      b64([
        {
          name: 'devtools',
          actions: [
            { id: 'open', title: 'Öffnen — DevTools', menu: 'pane', surface: 'popup' },
            { id: 'quiet', title: 'Quiet', surface: 'split' },
          ],
          linkHosts: [],
          textLinks: false,
          guards: [],
        },
      ]),
    );
    expect(plugins).toEqual([
      {
        name: 'devtools',
        actions: [
          { id: 'open', title: 'Öffnen — DevTools', menu: 'pane', surface: 'popup' },
          { id: 'quiet', title: 'Quiet', menu: null, surface: 'split' },
        ],
        linkHosts: [],
        textLinks: false,
        guards: [],
      },
    ]);
  });

  it('reads the closes a plugin guards, and drops an event it does not know', () => {
    const [plugin] = parseInventory(
      b64([{ name: 'git', actions: [], guards: ['tab.close', 'window.close', 7] }]),
    );
    expect(plugin.guards).toEqual(['tab.close']);
    expect(guardedCloses([plugin])).toEqual(new Set(['tab.close']));
    expect(parseInventory(b64([{ name: 'old', actions: [] }]))[0].guards).toEqual([]);
  });

  it('reads what checks and greys out an item, and drops a rule it cannot read', () => {
    const [plugin] = parseInventory(
      b64([
        {
          name: 'rows',
          actions: [
            {
              id: 'a',
              title: 'A',
              checked: { layout: 'main' },
              disabled: { state: 'on', is: '1' },
            },
            { id: 'b', title: 'B', checked: { state: 'No Key' }, disabled: 7 },
          ],
        },
      ]),
    );
    const [a, b] = plugin.actions;
    expect(a).toMatchObject({ checked: { layout: 'main' }, disabled: { state: 'on', is: '1' } });
    expect(b).not.toHaveProperty('checked');
    expect(b).not.toHaveProperty('disabled');
  });

  it("a rule reads its own plugin's state and layout only", () => {
    const tab = { layoutName: 'rows.main', tabState: { 'rows.on': '1' } };
    expect(ruleHolds('rows', { layout: 'main' }, tab)).toBe(true);
    expect(ruleHolds('cols', { layout: 'main' }, tab)).toBe(false);
    expect(ruleHolds('rows', { state: 'on' }, tab)).toBe(true);
    expect(ruleHolds('rows', { state: 'on', is: '2' }, tab)).toBe(false);
    expect(ruleHolds('cols', { state: 'on' }, tab)).toBe(false);
    expect(ruleHolds('rows', { state: 'on' }, {})).toBe(false);
    expect(ruleHolds('rows', { state: 'on' }, null)).toBe(false);
  });

  it('drops names a command line could not carry, and unknown menus', () => {
    const plugins = parseInventory(
      b64([
        { name: 'bad name', actions: [] },
        {
          name: 'ok',
          actions: [
            { id: '$(id)', title: 'X', menu: 'pane' },
            { id: 'fine', title: 'Fine', menu: 'toolbar' },
            { id: 'blank', title: '   ', menu: 'pane' },
          ],
          linkHosts: [],
          textLinks: false,
          guards: [],
        },
      ]),
    );
    expect(plugins).toEqual([
      {
        name: 'ok',
        actions: [{ id: 'fine', title: 'Fine', menu: null, surface: 'split' }],
        linkHosts: [],
        textLinks: false,
        guards: [],
      },
    ]);
  });

  it('keeps the link hosts a URL handler takes, and drops any that is not a host', () => {
    const [plugin] = parseInventory(
      b64([
        {
          name: 'links',
          actions: [],
          link_hosts: ['claude.ai', 'xn--80ak6aa92e.com', 'Evil Host', 'a/b', 7],
          text_links: true,
        },
      ]),
    );
    expect(plugin.linkHosts).toEqual(['claude.ai', 'xn--80ak6aa92e.com']);
    expect(plugin.textLinks).toBe(true);
  });

  it.each(['', '   ', 'not base64 !!', btoa('{"not":"an array"}'), btoa('[1,')])(
    'an unreadable option %j is no plugins',
    (raw) => {
      expect(parseInventory(raw)).toEqual([]);
    },
  );
});

describe('pluginMenuEntries', () => {
  const plugins: PluginInfo[] = [
    {
      name: 'a',
      actions: [
        { id: 'x', title: 'X', menu: 'pane', surface: 'split' },
        { id: 'y', title: 'Y', menu: 'selection', surface: 'tab' },
      ],
      linkHosts: [],
      textLinks: false,
      guards: [],
    },
    {
      name: 'b',
      actions: [{ id: 'z', title: 'Z', menu: 'pane', surface: 'float' }],
      linkHosts: [],
      textLinks: false,
      guards: [],
    },
  ];

  it('lists a menu’s actions in inventory order', () => {
    expect(pluginMenuEntries(plugins, 'pane').map((e) => `${e.plugin}:${e.action.id}`)).toEqual([
      'a:x',
      'b:z',
    ]);
    expect(pluginMenuEntries(plugins, 'app')).toEqual([]);
  });
});
