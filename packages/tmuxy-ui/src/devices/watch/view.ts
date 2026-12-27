/**
 * The watch page's picture of a session: the tabs, one tab's panes as boxes on
 * a map, and each pane's text. Plain data, so a test can read it without a
 * browser.
 */
import type { ClientState, TmuxPane } from '../../domain/client';
import type { PaneId, WindowId } from '../../domain/ids';
import { aggregatePaneState, paneStateFor, type PaneStateName } from '../../domain/paneState';
import { stripTabs } from '../../domain/windows';
import { isWideChar } from '../../components/terminal/terminalShared';
import { shownPanes, shownWindow } from '../shown';

export interface WatchTab {
  readonly id: WindowId;
  readonly label: string;
  /** The tab on the watch, which need not be the session's active one. */
  readonly shown: boolean;
  readonly state: PaneStateName;
}

export interface WatchPane {
  readonly id: PaneId;
  readonly command: string;
  readonly state: PaneStateName;
  readonly active: boolean;
  /** Its place on the map, in percent of the tab. */
  readonly box: { left: number; top: number; width: number; height: number };
  /** What it shows, without the blank rows under it. */
  readonly lines: readonly string[];
}

export interface WatchView {
  readonly tabs: readonly WatchTab[];
  readonly panes: readonly WatchPane[];
}

/** A rule or a run of padding longer than this wraps into noise on a watch. */
const LONGEST_RUN = 20;
const LONG_RUN = new RegExp(`([^\\p{L}\\p{N}])\\1{${LONGEST_RUN},}`, 'gu');

function paneLines(pane: TmuxPane): string[] {
  const lines = pane.content.map((line) =>
    line
      // tmux reserves a blank cell after a wide character.
      .filter((cell, i) => !(i > 0 && isWideChar(line[i - 1].c) && cell.c.trim() === ''))
      .map((cell) => (cell.c === '' ? ' ' : cell.c))
      .join('')
      .trimEnd()
      .replace(LONG_RUN, '$1'.repeat(LONGEST_RUN)),
  );
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * `picked` is the tab chosen on the watch: only the watch moves to it. With
 * none, or one that has closed, the watch follows the session's active tab.
 */
export function watchView(state: ClientState, picked: WindowId | null): WatchView {
  const windows = stripTabs(state.windows);
  const window = windows.find((w) => w.id === picked) ?? shownWindow(state, windows);
  const tabs = windows.map((w) => ({
    id: w.id,
    label: `${w.index}:${w.name}`,
    shown: w.id === window?.id,
    state: aggregatePaneState(
      state.panes.filter((p) => p.windowId === w.id).map((p) => paneStateFor(p)),
    ),
  }));
  if (!window) return { tabs, panes: [] };

  // In reading order: tmuxy sends them in no particular one.
  const panes = shownPanes(window, state.panes).sort((a, b) => a.y - b.y || a.x - b.x);
  const left = Math.min(...panes.map((p) => p.x));
  const top = Math.min(...panes.map((p) => p.y));
  const width = Math.max(1, ...panes.map((p) => p.x + p.width - left));
  const height = Math.max(1, ...panes.map((p) => p.y + p.height - top));
  return {
    tabs,
    panes: panes.map((p) => ({
      id: p.tmuxId,
      command: p.command,
      state: paneStateFor(p),
      active: p.active,
      box: {
        left: ((p.x - left) / width) * 100,
        top: ((p.y - top) / height) * 100,
        width: (p.width / width) * 100,
        height: (p.height / height) * 100,
      },
      lines: paneLines(p),
    })),
  };
}
