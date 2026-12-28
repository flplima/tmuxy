/**
 * A tab's `text` items are asked of tmux again when what the client knows of
 * the tab changes; anything else waits for the slow timer, seconds late.
 */

import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../machines/app/context';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { everyPaneKey } from '../useTextItems';

const W = wid('@1');
const key = (tab: Parameters<typeof modelWindow>[2]) =>
  everyPaneKey({
    ...createInitialContext(),
    windows: [modelWindow(W, 0, tab)],
    panes: [modelPane(pid('%1'), W)],
    activeWindowId: W,
    activePaneId: pid('%1'),
  });

describe('what has a tab’s text items asked again', () => {
  it('is the layout its tab asks for, and what plugins keep on it', () => {
    const plain = key({});
    expect(key({})).toBe(plain);
    expect(key({ layoutName: 'grid.wide' })).not.toBe(plain);
    expect(key({ tabState: { 'grid.on': '1' } })).not.toBe(plain);
  });
});
