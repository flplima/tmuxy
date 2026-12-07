/**
 * A recorded state (`stories/fixtures/gen/*.json`) as the plain description
 * the mock draws: the tabs, the active tab's panes in tmux's cells with their
 * titles and text, and the status line. The same state the app story replays,
 * so mock and app show one session.
 */

import type { Fixture } from '../fixtures/FixtureAdapter';
import type { PaneTree } from '../../domain/wire';
import type { MockScene } from './UiMock';

type State = Fixture['states'][string];
type WirePane = State['panes'][number];

const lineText = (row: readonly { c: string }[]): string => row.map((cell) => cell.c).join('');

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
    .map((w) => ({ name: w.name, active: w.id === state.active_window_id }));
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
  const panes = state.panes
    .filter((p) => p.window_id === state.active_window_id)
    .map((p) => ({
      id: p.tmux_id,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      title: titleOf(p),
      active: p.tmux_id === state.active_pane_id && !keyboardInFloat,
      lines: p.content.map(lineText),
    }));
  const prefix = keyLabel(fixture.keybindings.prefix_key);
  return {
    tabs,
    panes,
    tree: (window?.pane_tree ?? null) as PaneTree | null,
    floats,
    status: {
      left: `[${prefix}] prefix · [ctrl+hjkl] panes · [ctrl+1-9] tabs`,
      right: `${fixture.hostname ?? 'localhost'}  [${state.session_name}]`,
    },
  };
}
