/**
 * Only a stacked tab's folded rows are drawn as cards (their header alone):
 * a tiled tab's pane split down to one row shows that row, its text and its
 * cursor.
 */

import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../app/context';
import { selectPaneCollapsed } from '../panesAndSidebars';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';

const W = wid('@1');
const OPEN = pid('%1');
const ROW = pid('%2');

const context = (collapsible: boolean) => ({
  ...createInitialContext(),
  windows: [modelWindow(W, 0, { active: true, collapsible })],
  panes: [
    modelPane(OPEN, W, { height: 22, active: true }),
    modelPane(ROW, W, { y: 23, height: 1 }),
  ],
  activeWindowId: W,
  activePaneId: OPEN,
});

describe('selectPaneCollapsed', () => {
  it("draws a tiled tab's one-row pane with its row", () => {
    expect(selectPaneCollapsed(context(false), ROW)).toBe(false);
  });

  it("draws a stacked tab's one-row pane as a card, and its open row in full", () => {
    expect(selectPaneCollapsed(context(true), ROW)).toBe(true);
    expect(selectPaneCollapsed(context(true), OPEN)).toBe(false);
  });
});
