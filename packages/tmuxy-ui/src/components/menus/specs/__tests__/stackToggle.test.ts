/**
 * Stacked Panes folds a tab's rows: the panes one above the other at its top
 * split. A tab of several panes whose top split is side by side has no rows
 * to fold, so the entry is offered disabled there, rather than turning its
 * icon on while nothing changes. A tab of one pane can be stacked first and
 * split after, and a tab already stacked can always be turned back.
 */

import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../../machines/app/context';
import { modelPane, modelWindow } from '../../../../test/model';
import { pid, wid } from '../../../../test/wire';
import type { PaneTree } from '../../../../domain/wire';
import { tabMenuSpec } from '../tabMenu';

const W = wid('@1');
const [A, B, C, D] = [pid('%1'), pid('%2'), pid('%3'), pid('%4')];

function toggle(paneTree: PaneTree, collapsible = false) {
  const spec = tabMenuSpec(
    {
      ...createInitialContext(),
      windows: [modelWindow(W, 0, { active: true, paneTree, collapsible })],
      panes: [A, B, C, D].map((id) => modelPane(id, W)),
      activeWindowId: W,
      activePaneId: A,
    },
    { windowId: W },
  );
  return spec.find((n) => n.kind === 'checkbox' && n.id === 'tab-stack-toggle');
}

const COLUMN: PaneTree = { vertical: true, children: [A, B, C] };
const BESIDE_A_COLUMN: PaneTree = {
  vertical: false,
  children: [A, { vertical: true, children: [B, C, D] }],
};

describe('the tab menu’s Stacked Panes', () => {
  it('is offered on a tab of rows', () => {
    expect(toggle(COLUMN)).toMatchObject({ checked: false });
    expect(toggle(COLUMN)).not.toMatchObject({ disabled: true });
  });

  it('is disabled on a tab of panes side by side: a pane beside a column', () => {
    expect(toggle(BESIDE_A_COLUMN)).toMatchObject({ disabled: true });
  });

  it('is offered on a tab of one pane, whose later splits fold', () => {
    expect(toggle(A)).toMatchObject({ checked: false });
    expect(toggle(A)).not.toMatchObject({ disabled: true });
  });

  it('can still be turned off on a stacked tab whose layout no longer folds', () => {
    expect(toggle(BESIDE_A_COLUMN, true)).toMatchObject({ checked: true });
    expect(toggle(BESIDE_A_COLUMN, true)).not.toMatchObject({ disabled: true });
  });
});
