/**
 * Stacks for the mocks, built from their rows: what tmux gives a stack today
 * (each folded row two lines, a header and a blank row, so the open row loses
 * two lines for every row folded) and the proposed fold area
 * (`stackFold.ts`: every folded row inside the same two rows, the open row
 * always the tab's rows minus two). A row is one pane, or two side by side.
 */

import { asFixture } from '../fixtures/FixtureAdapter';
import stack from '../fixtures/gen/ui-check-stack.json';
import { sceneFromFixture } from './mockScene';
import { FOLD_ROWS, foldRows, foldStep } from './stackFold';
import type { MockPaneSpec, MockScene } from './UiMock';

export const STACK_COLS = 80;
export const STACK_ROWS = 24;

export interface Member {
  id: string;
  title: string;
}

/** One row of a stack: a pane, or two panes side by side. */
export type Row = Member[];

export type StackLayout = 'today' | 'fold';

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
    ...(row.length > 1 ? { half: i === 0 ? 'left' : 'right' } : {}),
  };
}

/** Today: tmux's lines, top to bottom; a folded row is one line under its header, the open row the rest. */
function todayRows(rows: Row[], open: number) {
  const openHeight = STACK_ROWS - 1 - 2 * (rows.length - 1);
  let y = 1;
  return rows.map((_, k) => {
    const place = { y, height: k === open ? openHeight : 1 };
    y += place.height + 1;
    return place;
  });
}

/** Proposed: the folded rows in the two rows of the fold area, the open row the rest. */
function foldedRows(rows: Row[], open: number) {
  const shares = foldRows(open, rows.length - 1 - open);
  const heights = [...shares.above, STACK_ROWS - FOLD_ROWS, ...shares.below];
  let row = 0;
  return rows.map((_, k) => {
    const rowsDrawn = heights[k];
    const at = row;
    row += rowsDrawn;
    if (k === open) return { y: at + 1, height: rowsDrawn - 1 };
    const step = foldStep(Math.abs(k - open) - 1);
    // tmux's own place does not matter here: one folded line, for the padding's share-out.
    return { y: 1, height: 1, fold: { row: at, rows: rowsDrawn, step } };
  });
}

/**
 * A tab of `rows`, top to bottom, `open` the row that is open and `active`
 * the pane with the keyboard; `extra` panes drawn too (hidden by the demo
 * until a step shows them).
 */
export function stackScene(
  rows: Row[],
  open: number,
  active: string,
  layout: StackLayout,
  extra: MockPaneSpec[] = [],
): MockScene {
  const places = layout === 'today' ? todayRows(rows, open) : foldedRows(rows, open);
  const panes = rows.flatMap((row, k) =>
    row.map((m, i) => ({ ...member(m, i, row, active), ...places[k] })),
  );
  return { ...base, tree: null, panes: [...panes, ...extra] };
}

/** One pane of a stack scene, by id: what a demo draws once more, hidden, to show it later. */
export const paneOf = (scene: MockScene, id: string) => scene.panes.find((p) => p.id === id)!;
