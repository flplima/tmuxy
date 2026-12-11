/**
 * Stacks for the mocks, built from their rows: the lines tmux gives a stack
 * (each folded row two lines, a header and a blank row, in a window made
 * taller by what the folded rows take past two rows) drawn as the app draws
 * them, by the app's own mapping (`foldStack`, domain/stackFold.ts): every
 * folded row inside the same two rows, the open row always the tab's rows
 * minus two. A row is one pane, or two side by side.
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import stack from '../fixtures/gen/ui-check-stack.json';
import { sceneFromFixture } from './mockScene';
import { foldStack } from '../../domain/stackFold';
import { PaneId } from '../../domain/ids';
import type { PaneTree } from '../../domain/wire';
import type { MockPaneSpec, MockScene } from './UiMock';

export const STACK_COLS = 80;
export const STACK_ROWS = 24;

export interface Member {
  id: string;
  title: string;
}

/** One row of a stack: a pane, or two panes side by side. */
export type Row = Member[];

/** What each pane shows when it is open. */
const TEXT: Record<string, string[]> = {
  shell: ['$ git status', 'On branch main', '$ '],
  tests: ['$ npm test', 'PASS  src/app.test.ts', '$ '],
  zsh: ['$ '],
};

const base = sceneFromFixture(asFixture(stack), 'bottom-open');

/** Columns of a row's members: the whole width, or two halves and tmux's separator between. */
const HALF = (STACK_COLS - 1) / 2;
const columns = (row: Row) =>
  row.length === 1
    ? [{ x: 0, width: STACK_COLS }]
    : [
        { x: 0, width: Math.floor(HALF) },
        { x: Math.floor(HALF) + 1, width: Math.ceil(HALF) },
      ];

function member(m: Member, i: number, row: Row, active: string): MockPaneSpec {
  const on = m.id === active;
  const text = TEXT[m.title] ?? ['$ '];
  return {
    id: m.id,
    ...columns(row)[i],
    y: 0,
    height: 0,
    title: m.title,
    active: on,
    rows: text.map((t) => [{ text: t }]),
    cursor: on ? { x: 2, y: text.length - 1, char: ' ' } : null,
  };
}

/**
 * tmux's lines, top to bottom: a folded row is one line under its header,
 * the open row the rest of a window two lines taller for every folded row
 * past the first (`layout::fold_extra_rows`, tmuxy-core).
 */
function tmuxRows(rows: Row[], open: number) {
  const folded = rows.length - 1;
  const windowRows = STACK_ROWS + 2 * Math.max(0, folded - 1);
  const openHeight = windowRows - 1 - 2 * folded;
  let y = 1;
  return rows.map((_, k) => {
    const place = { y, height: k === open ? openHeight : 1 };
    y += place.height + 1;
    return place;
  });
}

const treeOf = (rows: Row[]): PaneTree => ({
  vertical: true,
  children: rows.map((row) =>
    row.length === 1
      ? PaneId.make(row[0].id)
      : { vertical: false, children: row.map((m) => PaneId.make(m.id)) },
  ),
});

/**
 * A tab of `rows`, top to bottom, `open` the row that is open and `active`
 * the pane with the keyboard; `extra` panes drawn too (hidden by the demo
 * until a step shows them).
 */
export function stackScene(
  rows: Row[],
  open: number,
  active: string,
  extra: MockPaneSpec[] = [],
): MockScene {
  const places = tmuxRows(rows, open);
  const panes = rows.flatMap((row, k) =>
    row.map((m, i) => ({ ...member(m, i, row, active), ...places[k], tmuxId: PaneId.make(m.id) })),
  );
  return { ...base, tree: null, panes: [...foldStack(panes, treeOf(rows)), ...extra] };
}

/** One pane of a stack scene, by id: what a demo draws once more, hidden, to show it later. */
export const paneOf = (scene: MockScene, id: string) => scene.panes.find((p) => p.id === id)!;
