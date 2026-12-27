/** Which tab and which of its panes a device page draws. */
import type { ClientState, TmuxPane, TmuxWindow } from '../domain/client';

/** The tab on screen: tmux's active window when it is a tab, else the first tab. */
export function shownWindow(state: ClientState, tabs: readonly TmuxWindow[]): TmuxWindow | null {
  return tabs.find((w) => w.id === state.activeWindowId) ?? tabs[0] ?? null;
}

/** The panes the tab draws: all of them, or only the zoomed one. */
export function shownPanes(window: TmuxWindow, panes: readonly TmuxPane[]): TmuxPane[] {
  const inWindow = panes.filter((p) => p.windowId === window.id);
  if (!window.zoomed) return inWindow;
  const zoomed = inWindow.find((p) => p.active) ?? inWindow[0];
  return zoomed ? [{ ...zoomed, x: 0, y: 0 }] : [];
}
