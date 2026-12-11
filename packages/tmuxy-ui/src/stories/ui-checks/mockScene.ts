/**
 * A recorded state (`stories/fixtures/gen/*.json`) as the plain description
 * the mock draws: the tabs, the active tab's panes in tmux's cells with their
 * titles and text, and the status line. The same state the app story replays,
 * so mock and app show one session.
 */

import type { Fixture } from '../fixtures/FixtureAdapter';
import type { PaneTree } from '../../domain/wire';
import type { MockScene } from './UiMock';
import { rowRuns } from './mockCells';
import { foldStack } from '../../domain/stackFold';
import { PaneId } from '../../domain/ids';

type State = Fixture['states'][string];
type WirePane = State['panes'][number];

/** What the header names a pane by: its title, or the program it runs. */
const titleOf = (pane: WirePane): string => pane.title || pane.command;

/** The tmux prefix as the status line spells it (`C-a` → `ctrl+a`). */
const keyLabel = (key: string): string => key.replace(/^C-/, 'ctrl+');

export function sceneFromFixture(fixture: Fixture, stateName: string): MockScene {
  const state = fixture.states[stateName];
  if (!state) throw new Error(`the recording has no state "${stateName}"`);
  const window = state.windows.find((w) => w.id === state.active_window_id);
  const tabs = state.windows
    .filter((w) => w.window_type === 'tab')
    .sort((a, b) => a.index - b.index)
    .map((w) => ({
      name: w.name,
      active: w.id === state.active_window_id,
      ...(w.collapsible && { stacked: true }),
    }));
  const floats = state.windows
    .filter((w) => w.window_type === 'float' && !w.float_drawer)
    .flatMap((w) => {
      const pane = state.panes.find((p) => p.window_id === w.id);
      if (!pane) return [];
      const cols = w.float_width ?? pane.width;
      const rows = w.float_height ?? pane.height;
      return [{ id: pane.tmux_id, cols, rows, title: titleOf(pane) }];
    });
  // An open float holds the keyboard, and no tiled pane reads as active then.
  const keyboardInFloat = floats.length > 0;
  const tree = (window?.pane_tree ?? null) as PaneTree | null;
  // A stacked tab drawn as the app maps it: its folded rows in the fold area.
  const cells = state.panes
    .filter((p) => p.window_id === state.active_window_id)
    .map((p) => ({
      tmuxId: PaneId.make(p.tmux_id),
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
    }));
  const stacked = window?.collapsible && !window.zoomed;
  const shown = new Map(
    (stacked ? foldStack(cells, tree) : cells).map((c) => [c.tmuxId as string, c]),
  );
  const panes = state.panes
    .filter((p) => p.window_id === state.active_window_id)
    .map((p) => ({
      ...shown.get(p.tmux_id)!,
      id: p.tmux_id,
      title: titleOf(p),
      active: p.tmux_id === state.active_pane_id && !keyboardInFloat,
      rows: p.content.map(rowRuns),
      // The block the app draws over the active pane's cell (SmoothCursor).
      cursor:
        p.tmux_id === state.active_pane_id && !keyboardInFloat && !p.cursor_hidden
          ? { x: p.cursor_x, y: p.cursor_y, char: p.content[p.cursor_y]?.[p.cursor_x]?.c ?? ' ' }
          : null,
    }));
  const prefix = keyLabel(fixture.keybindings.prefix_key);
  return {
    tabs,
    panes,
    tree,
    floats,
    // The app's normal-mode hints (`components/statusLineHints.ts`): the
    // prefix, the ctrl+hjkl panes the recorded config binds, the tab chord.
    status: {
      hints: [
        { key: prefix, label: 'prefix' },
        { key: 'ctrl+hjkl', label: 'panes' },
        { key: 'ctrl+1-9', label: 'tabs' },
      ],
      host: fixture.hostname ?? 'localhost',
      session: `[${state.session_name}]`,
    },
  };
}
