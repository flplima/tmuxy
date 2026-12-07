/**
 * A divider drag's commands, through the app machine as the app runs it: the
 * pointer listener, the resize machine, and the store the commands go to.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { recorder, startApp } from '../../../test/app';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { RESIZE_SEND_INTERVAL_MS } from '../resizeMachine';
import { selectGridSlack, selectVisiblePanes } from '../../selectors/panesAndSidebars';
import { centeringOffset, gridExtent, gridPixelSize } from '../../../domain/paneGeometry';
import { slackDividerBox } from '../../../domain/paneSlack';

const LEFT = pid('%0');
const RIGHT = pid('%1');
const TAB = wid('@0');
/** px per column in these tests. */
const CELL = 10;

/** Two panes side by side, the divider between them held at x=400. */
function dragging() {
  const store = recorder();
  const actor = startApp({
    context: {
      panes: [
        modelPane(LEFT, TAB, { x: 0, width: 40, active: true }),
        modelPane(RIGHT, TAB, { x: 41, width: 39 }),
      ],
      windows: [modelWindow(TAB, 0, { active: true })],
      activeWindowId: TAB,
      activePaneId: LEFT,
      totalWidth: 80,
      totalHeight: 24,
      charWidth: CELL,
      charHeight: 20,
    },
    actors: { tmuxStoreActor: store.logic },
  });
  actor.send({ type: 'RESIZE_START', paneId: LEFT, handle: 'e', startX: 400, startY: 100 });
  /** The columns each resize command moved the edge by, right positive. */
  const sent = () =>
    store
      .ops()
      .flatMap((op) =>
        op._tag === 'ResizePanes'
          ? [op.steps.reduce((sum, s) => sum + (s.direction === 'R' ? s.cells : -s.cells), 0)]
          : [],
      );
  return {
    sent,
    /** The pointer `cols` columns right of where the drag began. */
    moveTo: (cols: number) =>
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 + cols * CELL })),
    release: () => window.dispatchEvent(new MouseEvent('mouseup')),
    answer: () => actor.send({ type: 'RESIZE_ANSWERED' }),
    stop: () => actor.stop(),
  };
}

describe('a divider drag', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it('over a slow link sends a command a round trip, each carrying what the pointer moved meanwhile', () => {
    const drag = dragging();
    drag.moveTo(1);
    expect(drag.sent()).toEqual([1]);

    // A second of dragging while that command's answer is on its way back.
    for (let cols = 2; cols <= 11; cols++) {
      vi.advanceTimersByTime(100);
      drag.moveTo(cols);
    }
    expect(drag.sent()).toEqual([1]);

    // The answer lands with the pointer standing still: the ten columns go
    // at once, as one command.
    drag.answer();
    expect(drag.sent()).toEqual([1, 10]);
    drag.stop();
  });

  it('over a fast link is paced by its interval, as before', () => {
    const drag = dragging();
    // A column every 20ms, each command answered before the next move.
    for (let cols = 1; cols <= 12; cols++) {
      drag.moveTo(cols);
      drag.answer();
      vi.advanceTimersByTime(20);
    }
    // 240ms of dragging: a command at 0, 80 and 160ms.
    expect(drag.sent()).toHaveLength(Math.ceil(240 / RESIZE_SEND_INTERVAL_MS));
    expect(drag.sent().reduce((a, b) => a + b, 0)).toBe(9);
    drag.stop();
  });

  it('sends what is left when the mouse is released, answered or not', () => {
    const drag = dragging();
    drag.moveTo(1);
    vi.advanceTimersByTime(100);
    drag.moveTo(6);
    drag.release();
    expect(drag.sent()).toEqual([1, 5]);
    drag.stop();
  });
});

// Charmmy's 8px padding over four panes across the top and two across the
// bottom: the bottom row's two cards share the spare pixels in proportion to
// their cells, so each column the divider between them moves is wider than a
// cell. Counted in plain cells, the divider fell behind the pointer; and
// shared along the geometry's splits, the cards jumped where the dragged
// divider lined up with one in the top row.
describe('a divider drag in a padded theme', () => {
  const PADDED_CELL = 8.4;
  const CONTAINER = 1000;
  const ids = ['%0', '%1', '%2', '%3', '%4', '%5'].map(pid);
  const boxes: Array<[number, number, number, number]> = [
    [0, 1, 19, 11],
    [20, 1, 19, 11],
    [40, 1, 19, 11],
    [60, 1, 20, 11],
    [0, 13, 49, 11],
    [50, 13, 30, 11],
  ];

  function paddedDrag() {
    const actor = startApp({
      context: {
        panes: ids.map((id, i) => {
          const [x, y, width, height] = boxes[i];
          return modelPane(id, TAB, { x, y, width, height, active: i === 4 });
        }),
        windows: [
          modelWindow(TAB, 0, {
            active: true,
            paneTree: {
              vertical: true,
              children: [
                { vertical: false, children: ids.slice(0, 4) },
                { vertical: false, children: ids.slice(4) },
              ],
            },
          }),
        ],
        activeWindowId: TAB,
        activePaneId: ids[4],
        totalWidth: 80,
        totalHeight: 24,
        charWidth: PADDED_CELL,
        charHeight: 19,
        containerWidth: CONTAINER,
        panePadding: 8,
      },
      actors: { tmuxStoreActor: recorder().logic },
    });
    /** The divider between the bottom row's panes, as drawn: its centre, in px. */
    const drawnDivider = () => {
      const context = actor.getSnapshot().context;
      const panes = selectVisiblePanes(context);
      const slack = selectGridSlack(context);
      const extent = gridExtent(panes, null, { cols: 0, rows: 0 });
      const grid = gridPixelSize(extent.cols, extent.rows, PADDED_CELL, 19, slack);
      const left = panes.find((p) => p.tmuxId === ids[4])!;
      const box = slackDividerBox(
        {
          orientation: 'v',
          axisPos: left.x + left.width,
          start: left.y,
          end: left.y + left.height,
        },
        panes,
        slack,
        PADDED_CELL,
        19,
        centeringOffset(CONTAINER, grid.width),
        8,
      );
      return box.left + box.width / 2;
    };
    return { actor, drawnDivider };
  }

  it('keeps the drawn divider under the pointer, the whole drag', () => {
    const { actor, drawnDivider } = paddedDrag();
    const start = drawnDivider();
    actor.send({ type: 'RESIZE_START', paneId: ids[4], handle: 'e', startX: start, startY: 300 });
    const off: number[] = [];
    for (let px = -300; px <= 200; px += 7) {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: start + px, clientY: 300 }));
      off.push(Math.abs(drawnDivider() - (start + px)));
    }
    // Within half a step of the pointer: a column here is a little wider than a cell.
    expect(Math.max(...off)).toBeLessThanOrEqual(PADDED_CELL / 2 + 1);
    window.dispatchEvent(new MouseEvent('mouseup'));
    actor.stop();
  });
});
