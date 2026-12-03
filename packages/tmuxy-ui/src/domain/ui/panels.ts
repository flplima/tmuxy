/**
 * The panels of the sidebars (docs/CUSTOMIZATION.md, `sidebar.left` and
 * `sidebar.right`): which panels a column can show, which one it shows, and
 * the pane a `pane` or `page` panel runs in.
 *
 * Each column is one chrome window holding one pane. A panel tmuxy draws
 * itself (`builtin`, `list`) is drawn over the column whatever the pane runs.
 * A `pane` or `page` panel has a pane of its own: the one shown sits in the
 * column's window, the hidden ones are parked in the stash session
 * (`STASH_SESSION`) and swapped back in, so their programs keep running. A
 * pane says which panel it runs with `@tmuxy-panel` (`panelPaneKey`).
 */

import { listEveryPane } from '../commandHelpers';
import type { PanelPlacement, PanelRun } from '../panelTypes';
import { CLI_PATH, SCRIPTS_DIR, STASH_SESSION } from '../tmuxyConstants.gen';
import type { PaneId, WindowId } from '../ids';
import { layoutOrDefaults, DEFAULT_UI_LAYOUT } from './defaultLayout';
import { uiAreaItems, type UiItem, type UiLayout } from './layout';

/** A sidebar column. */
type SidebarSide = 'left' | 'right';

type PanelView = 'builtin' | 'pane' | 'list' | 'page';

/** One panel a column can show. */
export interface SidebarPanel {
  readonly id: string;
  readonly view: PanelView;
  readonly title?: string;
  readonly icon?: string;
  /** For `pane`: the argv it runs, none for the default shell. For `list`: the run that prints its rows. */
  readonly exec?: readonly string[];
  /** For `page`: an HTML file, relative to the config dir (a plugin's: to the plugin). */
  readonly page?: string;
}

/** The built-in panels tmuxy can draw, by id. */
export const TREE_PANEL = 'core.panel.tree';

const BUILTIN_PANELS: ReadonlySet<string> = new Set([TREE_PANEL]);

/** The pane a column's window holds while only drawn panels are shown. */
export const HOST_PANEL = 'host';

/**
 * What a column's pane that carries no `@tmuxy-panel` runs: one made by the
 * side's own default (the tree widget, the shell), as a restore makes it.
 */
export const DEFAULT_PANE_PANEL = { left: HOST_PANEL, right: 'core.panel.shell' } as const;

/** The area a side's panels are in. */
const SIDEBAR_AREA = { left: 'sidebar.left', right: 'sidebar.right' } as const;

/** Whether a panel of `view` has what it needs to be drawn. */
function drawable(id: string, view: PanelView, item: UiItem): boolean {
  if (view === 'builtin') return BUILTIN_PANELS.has(id);
  if (view === 'list') return Boolean(item.exec?.length);
  if (view === 'page') return Boolean(item.page);
  return true;
}

/** The panel `item` is, or null when it is none tmuxy can draw. */
export function panelOf(id: string, item: UiItem): SidebarPanel | null {
  if (item.kind !== 'panel') return null;
  const view = item.view ?? (item.page ? 'page' : 'pane');
  if (!drawable(id, view, item)) return null;
  return {
    id,
    view,
    ...(item.title ? { title: item.title } : {}),
    ...(item.icon ? { icon: item.icon } : {}),
    ...(item.exec?.length ? { exec: item.exec } : {}),
    ...(item.page ? { page: item.page } : {}),
  };
}

function panelsOf(layout: UiLayout, side: SidebarSide): SidebarPanel[] {
  return uiAreaItems(layout, SIDEBAR_AREA[side]).flatMap(({ id, item }) => {
    const panel = panelOf(id, item);
    return panel ? [panel] : [];
  });
}

const panelsCache = new WeakMap<UiLayout, Record<SidebarSide, readonly SidebarPanel[]>>();

/**
 * The panels `side`'s column can show, in order. A side whose area holds
 * none it can draw shows the default's, so a column always has something.
 */
export function sidebarPanels(
  layout: UiLayout | undefined,
  side: SidebarSide,
): readonly SidebarPanel[] {
  const resolved = layoutOrDefaults(layout);
  let cached = panelsCache.get(resolved);
  if (!cached) {
    const of = (s: SidebarSide) => {
      const own = panelsOf(resolved, s);
      return own.length > 0 ? own : panelsOf(DEFAULT_UI_LAYOUT, s);
    };
    cached = { left: of('left'), right: of('right') };
    panelsCache.set(resolved, cached);
  }
  return cached[side];
}

/** The panel shown: the one `id` names (the pick, or the window's tag), else the first. */
export function shownPanel(panels: readonly SidebarPanel[], id: string | null): SidebarPanel {
  return panels.find((p) => p.id === id) ?? panels[0];
}

/** Whether tmuxy draws the panel itself, so the column's keys are its own. */
export function isDrawnPanel(panel: SidebarPanel): boolean {
  return panel.view === 'builtin' || panel.view === 'list';
}

/** A `@tmuxy-panel` value: side, panel id, session (`panelPaneKey`). */
const PANE_KEY = /^(left|right)\/([^/]+)\/(.*)$/;

/** The `@tmuxy-panel` of the pane that runs `panelId` for `side` of `session`. */
export function panelPaneKey(side: SidebarSide, panelId: string, session: string): string {
  return `${side}/${panelId}/${session}`;
}

/** The pane a panel needs in the column's window: its own, or for a drawn one the host's. */
export function paneKeyFor(side: SidebarSide, panel: SidebarPanel, session: string): string {
  return panelPaneKey(side, isDrawnPanel(panel) ? HOST_PANEL : panel.id, session);
}

/** A word for a shell command line: as it is when plain, else single-quoted. */
function shellWord(word: string): string {
  return /^[\w./=:@%+-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;
}

/** Whether `id` is a plugin's item (`<plugin>.<name>`): neither tmuxy's own nor the user's. */
function isPluginItem(id: string): boolean {
  const prefix = id.split('.', 1)[0];
  return prefix !== id && prefix !== 'core' && prefix !== 'user';
}

/**
 * What runs in `panel`'s pane. A drawn panel's pane runs the tree widget,
 * which only holds the column's place. A page runs the preview widget on its
 * file, from the config dir; so does a program named relative to it. A
 * plugin's panel runs `tmuxy ui panel-run` with its id alone, which reads
 * what to run from the plugin itself, in the plugin's directory.
 */
export function panelRun(panel: SidebarPanel, hostCommand: string): PanelRun {
  if (isDrawnPanel(panel)) return { command: hostCommand, cwd: 'pane' };
  if (isPluginItem(panel.id)) {
    return { command: `"${CLI_PATH}" ui panel-run ${shellWord(panel.id)}`, cwd: 'pane' };
  }
  if (panel.view === 'page' && panel.page) {
    return {
      command: `${SCRIPTS_DIR}/tmuxy-widget-preview ${shellWord(panel.page)}`,
      cwd: 'config',
    };
  }
  const argv = panel.exec ?? [];
  if (argv.length === 0) return { command: null, cwd: 'pane' };
  const relative = argv[0].includes('/') && !argv[0].startsWith('/');
  return { command: argv.map(shellWord).join(' '), cwd: relative ? 'config' : 'pane' };
}

/** Every pane on the server, with its `@tmuxy-panel` and whether it is parked. */
export const PANEL_PANES_QUERY = listEveryPane(
  `#{pane_id} #{?#{==:#{session_name},${STASH_SESSION}},stash,-} #{@tmuxy-panel}`,
);

export interface PanelPaneRow {
  readonly paneId: PaneId;
  readonly parked: boolean;
  readonly key: string;
}

/** The answer to `PANEL_PANES_QUERY`. */
export function parsePanelPanes(raw: string): PanelPaneRow[] {
  const rows: PanelPaneRow[] = [];
  for (const line of raw.split('\n')) {
    const match = /^(%\d+) (stash|-) ?(.*)$/.exec(line);
    if (match)
      rows.push({ paneId: match[1] as PaneId, parked: match[2] === 'stash', key: match[3] });
  }
  return rows;
}

/**
 * The panes, shown or parked, of the plugin panels the layout no longer has
 * (their plugin was removed), for the side and session of `key`: every one
 * whose key is not among `live` (the keys of the panels the column can
 * show). A `user.` panel's pane is kept, so an edit of `ui.toml` kills
 * nothing.
 */
export function gonePanes(
  rows: readonly PanelPaneRow[],
  key: string,
  live: readonly string[],
): PaneId[] {
  const own = PANE_KEY.exec(key);
  if (!own) return [];
  return rows.flatMap((row) => {
    const match = PANE_KEY.exec(row.key);
    const gone =
      match !== null &&
      match[1] === own[1] &&
      match[3] === own[3] &&
      isPluginItem(match[2]) &&
      !live.includes(row.key);
    return gone ? [row.paneId] : [];
  });
}

/**
 * What it takes for the column to hold the pane of `key`, from the server's
 * panes: nothing when it does already.
 */
export function placePanelPane(
  rows: readonly PanelPaneRow[],
  column: { readonly windowId: WindowId; readonly current: PaneId; readonly fallbackKey: string },
  key: string,
  run: PanelRun,
): PanelPlacement | null {
  const current = rows.find((r) => r.paneId === column.current);
  if (!current || current.key === key) return null;
  const parked = rows.find((r) => r.parked && r.key === key)?.paneId ?? null;
  return {
    windowId: column.windowId,
    current: column.current,
    currentKey: current.key === '' ? column.fallbackKey : null,
    key,
    parked,
    run,
    makeStash: !rows.some((r) => r.parked),
  };
}
