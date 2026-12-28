/**
 * The installed plugins, as the client's menus know them.
 *
 * `tmuxy plugin install|update|remove` (and every server as it attaches)
 * writes the inventory into the global tmux option `@tmuxy-plugins`, base64
 * of a JSON array (`tmuxy_core::plugins::inventory`), and its revision into
 * `@tmuxy-plugins-rev`, which rides the state stream (`pluginsRev`). A new
 * revision has the machine read the option once (`FETCH_PLUGINS`) and parse
 * it here. Anything malformed is dropped rather than shown: a name reaches a
 * tmux command line (`TmuxOp.PluginAction`), so only the alphabet the server
 * accepts gets through.
 */

import { decodeBase64Text } from './base64';

export type PluginMenu = 'app' | 'pane' | 'selection';

/** What of a tab checks an action's menu item, or greys it out (`TabRule` in the core). */
export type TabRule =
  | { readonly state: string; readonly is?: string }
  | { readonly layout: string };

/** What a tab holds that a rule reads. */
export interface RuledTab {
  readonly layoutName?: string | null;
  readonly tabState?: Readonly<Record<string, string>>;
}

export interface PluginActionInfo {
  readonly id: string;
  readonly title: string;
  /** `null`: no menu offers it (`tmuxy plugin action` and keys still can). */
  readonly menu: PluginMenu | null;
  readonly surface: string;
  /** Its menu item is a checkbox, checked while this holds. */
  readonly checked?: TabRule;
  /** Its menu item is greyed out while this holds. */
  readonly disabled?: TabRule;
}

export interface PluginInfo {
  readonly name: string;
  readonly actions: ReadonlyArray<PluginActionInfo>;
  /** Hosts its URL handlers take; the server checks the whole URL. */
  readonly linkHosts: ReadonlyArray<string>;
  /** Whether it has text handlers, which run on the server. */
  readonly textLinks: boolean;
  /** The closes it has `[[guards]]` for: the app asks before one (`run_close_guards`). */
  readonly guards: ReadonlyArray<GuardEvent>;
}

/** A close a plugin's guard can object to (`GuardEvent` in `plugins/manifest/guards.rs`). */
export type GuardEvent = 'pane.close' | 'tab.close';

const GUARD_EVENTS: ReadonlySet<string> = new Set<GuardEvent>(['pane.close', 'tab.close']);

export const PLUGINS_OPTION = '@tmuxy-plugins';

export const READ_PLUGINS_COMMAND = `show-options -gqv ${PLUGINS_OPTION}`;

/** A plugin or action name, as the server validates one. */
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function isPluginName(name: string): boolean {
  return NAME.test(name);
}

const MENUS: ReadonlySet<string> = new Set(['app', 'pane', 'selection']);

function asRule(raw: unknown): TabRule | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { state, is, layout } = raw as Record<string, unknown>;
  if (typeof layout === 'string' && isPluginName(layout)) return { layout };
  if (typeof state !== 'string' || !isPluginName(state)) return null;
  return typeof is === 'string' ? { state, is } : { state };
}

/** Whether `rule` of `plugin` holds for `tab`; false without a rule or a tab. */
export function ruleHolds(
  plugin: string,
  rule: TabRule | undefined,
  tab: RuledTab | null | undefined,
): boolean {
  if (!rule || !tab) return false;
  if ('layout' in rule) return tab.layoutName === `${plugin}.${rule.layout}`;
  const value = tab.tabState?.[`${plugin}.${rule.state}`];
  return rule.is === undefined ? value !== undefined : value === rule.is;
}

function asAction(raw: unknown): PluginActionInfo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !isPluginName(r.id)) return null;
  if (typeof r.title !== 'string' || r.title.trim() === '') return null;
  const menu = typeof r.menu === 'string' && MENUS.has(r.menu) ? (r.menu as PluginMenu) : null;
  const checked = asRule(r.checked);
  const disabled = asRule(r.disabled);
  return {
    id: r.id,
    title: r.title.slice(0, 80),
    menu,
    surface: typeof r.surface === 'string' ? r.surface : 'split',
    ...(checked && { checked }),
    ...(disabled && { disabled }),
  };
}

/** The inventory from the option's value; `[]` for anything unreadable. */
export function parseInventory(raw: string): PluginInfo[] {
  const value = raw.trim();
  if (value === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Text(value));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const plugins: PluginInfo[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.name !== 'string' || !isPluginName(e.name)) continue;
    const actions = Array.isArray(e.actions)
      ? e.actions.map(asAction).filter((a): a is PluginActionInfo => a !== null)
      : [];
    const linkHosts = Array.isArray(e.link_hosts)
      ? e.link_hosts.filter(
          (h): h is string => typeof h === 'string' && /^[a-z0-9.-]{1,253}$/.test(h),
        )
      : [];
    const guards = Array.isArray(e.guards)
      ? e.guards.filter((g): g is GuardEvent => typeof g === 'string' && GUARD_EVENTS.has(g))
      : [];
    plugins.push({ name: e.name, actions, linkHosts, textLinks: e.text_links === true, guards });
  }
  return plugins;
}

export interface PluginMenuEntry {
  readonly plugin: string;
  readonly action: PluginActionInfo;
}

export function pluginMenuEntries(
  plugins: ReadonlyArray<PluginInfo>,
  menu: PluginMenu,
): PluginMenuEntry[] {
  return plugins.flatMap((plugin) =>
    plugin.actions
      .filter((a) => a.menu === menu)
      .map((action) => ({ plugin: plugin.name, action })),
  );
}

/** A menu item's id for an action: what tests click by. */
export function pluginItemId(plugin: string, action: string): string {
  return `plugin:${plugin}:${action}`;
}

export function pluginLinkHosts(plugins: ReadonlyArray<PluginInfo>): {
  hosts: ReadonlySet<string>;
  text: boolean;
} {
  return {
    hosts: new Set(plugins.flatMap((p) => p.linkHosts)),
    text: plugins.some((p) => p.textLinks),
  };
}

/** The closes some installed plugin guards: only those ask the server first. */
export function guardedCloses(plugins: ReadonlyArray<PluginInfo>): ReadonlySet<GuardEvent> {
  return new Set(plugins.flatMap((p) => p.guards));
}
