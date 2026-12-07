/**
 * What this client tells the backend its size is, and how often: over a slow
 * link every report is a round trip, and tmux resizes for each one it takes.
 */
import { describe, it, expect } from 'vitest';
import { pid, wid } from '../../../test/wire';
import { modelPane, modelUpdate, modelWindow } from '../../../test/model';
import { recorder, startApp } from '../../../test/app';

const PANE = pid('%0');
const TAB = wid('@0');

/** The session as tmux has it: one pane, 80x24, the size a smaller client holds it at. */
const heldAt80x24 = (cursorX: number) =>
  modelUpdate(
    [modelPane(PANE, TAB, { active: true, cursorX })],
    [modelWindow(TAB, 0, { active: true })],
    { paneId: PANE, windowId: TAB },
  );

/** A client that measured 120x30, attached to a session drawn at 80x24. */
function largerClient() {
  const tmux = recorder();
  const actor = startApp({
    context: {
      panes: [modelPane(PANE, TAB, { active: true })],
      windows: [modelWindow(TAB, 0, { active: true })],
      activeWindowId: TAB,
      activePaneId: PANE,
      totalWidth: 80,
      totalHeight: 24,
      targetCols: 120,
      targetRows: 30,
      viewportMeasured: true,
    },
    actors: { tmuxActor: tmux.logic },
  });
  const reports = () =>
    tmux.received
      .filter((event) => event.type === 'SET_CLIENT_SIZE')
      .map((event) => [event.cols, event.rows]);
  return { actor, reports };
}

describe('the size a client reports', () => {
  it('is reported once while another client holds the session smaller, whatever is typed', () => {
    const { actor, reports } = largerClient();
    // Five keystrokes' worth of updates: the grid stays 80x24 throughout.
    for (let key = 1; key <= 5; key++) actor.send(heldAt80x24(key));
    expect(reports()).toEqual([[120, 30]]);
  });

  it('is reported again when the client measures another size', () => {
    const { actor, reports } = largerClient();
    actor.send(heldAt80x24(1));
    actor.send({ type: 'SET_TARGET_SIZE', cols: 100, rows: 30 });
    actor.send(heldAt80x24(2));
    expect(reports()).toEqual([
      [120, 30],
      [100, 30],
    ]);
  });

  it('is reported again on a new connection, which has never heard it', () => {
    const { actor, reports } = largerClient();
    actor.send(heldAt80x24(1));
    actor.send({ type: 'SET_TARGET_SIZE', cols: 120, rows: 30, resend: true });
    actor.send(heldAt80x24(2));
    expect(reports()).toEqual([
      [120, 30],
      [120, 30],
    ]);
  });
  // On a lossy link the one report can be the request that is lost. The
  // session then stayed at the other size, letterboxed, until the window was
  // resized or the stream reconnected.
  it('is reported again after a report that never reached the backend', () => {
    const { actor, reports } = largerClient();
    actor.send(heldAt80x24(1));
    actor.send({ type: 'CLIENT_SIZE_UNREPORTED', cols: 120, rows: 30 });
    actor.send(heldAt80x24(2));
    actor.send(heldAt80x24(3));
    expect(reports()).toEqual([
      [120, 30],
      [120, 30],
    ]);
  });

  it('a failed report of an older size does not undo a newer one', () => {
    const { actor, reports } = largerClient();
    actor.send(heldAt80x24(1));
    actor.send({ type: 'SET_TARGET_SIZE', cols: 100, rows: 30 });
    actor.send({ type: 'CLIENT_SIZE_UNREPORTED', cols: 120, rows: 30 });
    actor.send(heldAt80x24(2));
    expect(reports()).toEqual([
      [120, 30],
      [100, 30],
    ]);
  });

  // A theme's --pane-padding: the window gives up the cells its one pane needs
  // for a padding each side (12px of 9px columns is 2, of 24px rows is 1), and
  // takes them back when the theme has none.
  it('leaves room for a theme padding the panes, and takes it back', () => {
    const { actor, reports } = largerClient();
    actor.send(heldAt80x24(1));
    actor.send({ type: 'SET_CHAR_SIZE', charWidth: 9, charHeight: 24, cellGap: 0 });
    actor.send({ type: 'SET_PANE_PADDING', padding: 6 });
    actor.send({ type: 'SET_PANE_PADDING', padding: 0 });
    expect(reports()).toEqual([
      [120, 30],
      [118, 29],
      [120, 30],
    ]);
  });
});

// A page load: the size actor sends the cell and the theme's padding, then
// the size it measured (it holds that until the theme's sheets are in), and
// the state is fetched. Every size the backend hears, the fetch's included,
// is a resize of the session.
describe('the size a page load tells the backend', () => {
  /** A fresh page measuring 120x30 in 9x24 cells, its theme padding the panes by `padding`. */
  function load(padding: number) {
    const tmux = recorder();
    const actor = startApp({ actors: { tmuxActor: tmux.logic } });
    actor.send({ type: 'SET_CHAR_SIZE', charWidth: 9, charHeight: 24, cellGap: 0 });
    actor.send({ type: 'SET_PANE_PADDING', padding });
    actor.send({ type: 'SET_TARGET_SIZE', cols: 120, rows: 30 });
    /** The state as tmux has it, at `cols` x `rows`. */
    const state = (cols: number, rows: number, cursorX = 0) =>
      actor.send(
        modelUpdate(
          [modelPane(PANE, TAB, { active: true, width: cols, height: rows, cursorX })],
          [modelWindow(TAB, 0, { active: true })],
          { paneId: PANE, windowId: TAB },
        ),
      );
    /** Each size the backend was told: a fetch at one, or a report. */
    const told = () =>
      tmux.received.flatMap((event) =>
        (event.type === 'FETCH_INITIAL_STATE' && event.cols > 0) || event.type === 'SET_CLIENT_SIZE'
          ? [[event.cols, event.rows]]
          : [],
      );
    const fetches = () =>
      tmux.received
        .filter((event) => event.type === 'FETCH_INITIAL_STATE')
        .map((event) => [event.cols, event.rows]);
    const reconnect = () => {
      actor.send({ type: 'TMUX_RECONNECTING' });
      actor.send({ type: 'TMUX_RECONNECTED' });
    };
    return { state, told, fetches, reconnect };
  }

  it.each([
    // name, padding, tmux's size when the state comes, what the backend is told
    ['no padding: the fetch carries the size', 0, [120, 30], [[120, 30]], [[120, 30]]],
    // One pane padded 8px each side: 16px is 2 columns of 9px and 1 row of 24px.
    ['charmmy, a session at another size', 8, [80, 24], [[0, 0]], [[118, 29]]],
    ['charmmy, a reload at the same size', 8, [118, 29], [[0, 0]], [[118, 29]]],
    // 12px: 2 columns, 1 row.
    ['lisa, a session at another size', 6, [80, 24], [[0, 0]], [[118, 29]]],
  ] as const)('%s', (_, padding, [cols, rows], fetches, told) => {
    const page = load(padding);
    page.state(cols, rows);
    // The session at the size reported, and typing: nothing more is told.
    const [last] = page.told().slice(-1);
    page.state(last[0], last[1], 1);
    page.state(last[0], last[1], 2);
    expect(page.fetches()).toEqual(fetches);
    expect(page.told()).toEqual(told);
  });

  // The stream came back: the state is fetched again, with no size, and the
  // backend (perhaps restarted) hears the size again though it was reported
  // on the connection before.
  it('in a padded theme is told again after a reconnection', () => {
    const page = load(8);
    page.state(80, 24);
    page.state(118, 29);
    page.reconnect();
    page.state(118, 29);
    page.state(118, 29, 1);
    expect(page.fetches()).toEqual([
      [0, 0],
      [0, 0],
    ]);
    expect(page.told()).toEqual([
      [118, 29],
      [118, 29],
    ]);
  });
});
