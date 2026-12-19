/**
 * The action manifest: the registry as data, checked in at
 * `packages/tmuxy-core/assets/ui-actions.json` so what is not the UI (the
 * CLI's `tmuxy ui actions`, the policy check's catalog of menu ids) reads the
 * same list. A test beside this file fails when the file is stale and
 * rewrites it under `UPDATE_GENERATED=1`.
 */

import type { KeyBinding, KeyBindings } from '../wire';
import { DEFAULT_PREFIX } from '../tmuxyConstants.gen';
import { defaultActionKey } from './keys';
import { CORE_ACTION_IDS, actionDef, type ArgType, type ScopeKind } from './registry';

/**
 * The submenus the app's menus open, by id: not actions, but ids the catalog
 * and a layout name all the same. The registry test holds the menus to it.
 */
export const SUBMENU_IDS = [
  'menu-app',
  'menu-pane',
  'menu-tab',
  'menu-session',
  'menu-edit',
  'menu-window',
  'menu-window-style',
  'menu-view',
  'menu-theme',
  'menu-profiles',
  'menu-debug',
  'menu-customize',
  'menu-customize-hide',
] as const;

export interface ManifestAction {
  id: string;
  title: string;
  scope: ScopeKind;
  /** The menu item id, `prefix*` for a family. */
  menu?: string;
  /** Out of the box: `<table> <key>` tmux runs, or `app <keys>` the client answers. */
  key?: string;
  args?: Readonly<Record<string, ArgType>>;
  when?: string;
  /** Runs from the app only; `tmuxy ui run` refuses it. */
  input?: boolean;
}

export interface ActionManifest {
  /** What a plugin's actions are called; they are not listed. */
  pluginActions: string;
  actions: ManifestAction[];
  submenus: readonly string[];
}

export function actionManifest(defaults: KeyBindings): ActionManifest {
  return {
    pluginActions: '<plugin>.<id>',
    actions: CORE_ACTION_IDS.map((id) => {
      const def = actionDef(id);
      const key = defaultActionKey(defaults, id);
      return {
        id,
        title: def.title,
        scope: def.scope,
        ...(def.menu ? { menu: def.menu } : {}),
        ...(key ? { key } : {}),
        ...(def.args ? { args: def.args } : {}),
        ...(def.when ? { when: def.when } : {}),
        ...(def.input ? { input: true } : {}),
      };
    }),
    submenus: SUBMENU_IDS,
  };
}

const ALIAS = /command-alias\[\d+\]\s+'([a-z][a-z0-9-]*)=(.*)'\s*$/;

/** One `bind` line as its table and binding, a command-alias spelled out; null for any other line. */
function parseBind(
  line: string,
  aliases: ReadonlyMap<string, string>,
): { table: string; binding: KeyBinding } | null {
  const words = line.trim().match(/^bind(?:-key)?\s+(.*)$/);
  const args = words?.[1].match(/'[^']*'|"(?:[^"\\]|\\.)*"|\S+/g) ?? [];
  let table = 'prefix';
  let repeat = false;
  let i = 0;
  for (; i < args.length; i++) {
    if (args[i] === '-n') table = 'root';
    else if (args[i] === '-T') table = args[++i];
    else if (args[i] === '-r') repeat = true;
    else break;
  }
  const raw = args[i];
  if (!raw) return null;
  const key = /^'.*'$|^".*"$/.test(raw) ? raw.slice(1, -1) : raw === '\\\\' ? '\\' : raw;
  const [first, ...rest] = args.slice(i + 1);
  const command = [aliases.get(first) ?? first, ...rest].join(' ');
  return { table, binding: { key, command, description: '', ...(repeat ? { repeat } : {}) } };
}

/**
 * The bindings a set of tmux config files make, as `list-keys` would report
 * them: `bind [-n] [-r] [-T table] key command`, with a command-alias the
 * files define spelled out, as tmux runs it. Enough for the files tmuxy
 * ships; not a general tmux config parser.
 */
export function bindingsFromConf(texts: readonly string[]): KeyBindings {
  const lines = texts.flatMap((t) => t.split('\n'));
  const aliases = new Map<string, string>();
  for (const line of lines) {
    const alias = line.match(ALIAS);
    if (alias) aliases.set(alias[1], alias[2]);
  }
  const byTable = new Map<string, KeyBinding[]>();
  for (const line of lines) {
    const bind = parseBind(line, aliases);
    if (bind) byTable.set(bind.table, [...(byTable.get(bind.table) ?? []), bind.binding]);
  }
  const { prefix = [], root = [], ...tables } = Object.fromEntries(byTable);
  return {
    prefix_key: DEFAULT_PREFIX,
    repeat_time_ms: 500,
    prefix_bindings: prefix,
    root_bindings: root,
    tables,
  };
}
