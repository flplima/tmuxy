import { describe, test, expect } from 'vitest';
import { handleStateUpdate, applyDelta, isDeltaSeqGap } from '../deltaProtocol';
import type {
  ServerDelta,
  ServerState,
  ServerStateEncoded,
  StateUpdate,
  WirePaneEncoded,
} from '../wire';
import { wireDelta, wireState } from '../../test/wire';

describe('isDeltaSeqGap', () => {
  const delta = (seq: number): ServerDelta => wireDelta({ seq });

  test('no gap right after a full state (null prevSeq)', () => {
    expect(isDeltaSeqGap(null, delta(7))).toBe(false);
  });

  test('no gap when seq advances by exactly one', () => {
    expect(isDeltaSeqGap(5, delta(6))).toBe(false);
  });

  test('gap when a delta is dropped', () => {
    expect(isDeltaSeqGap(5, delta(7))).toBe(true);
  });

  test('gap when seq goes backwards or repeats', () => {
    expect(isDeltaSeqGap(5, delta(5))).toBe(true);
    expect(isDeltaSeqGap(5, delta(4))).toBe(true);
  });
});

function makePane(overrides: Partial<WirePaneEncoded> = {}): WirePaneEncoded {
  return {
    id: 0,
    tmux_id: '%0',
    window_id: '@0',
    content: [],
    cursor_x: 0,
    cursor_y: 0,
    width: 80,
    height: 24,
    x: 0,
    y: 0,
    active: true,
    command: 'zsh',
    title: '',
    border_title: '',
    in_mode: false,
    copy_cursor_x: 0,
    copy_cursor_y: 0,
    ...overrides,
  };
}

function makeState(overrides: Partial<ServerStateEncoded> = {}): ServerState {
  return wireState({
    session_name: 'test',
    active_window_id: '@0',
    active_pane_id: '%0',
    panes: [makePane()],
    windows: [{ id: '@0', index: 1, name: 'test', active: true, window_type: 'tab' }],
    total_width: 80,
    total_height: 24,
    ...overrides,
  });
}

const nonEmptyContent = [[{ c: 'h' }, { c: 'e' }, { c: 'l' }, { c: 'l' }, { c: 'o' }]];
const emptyContent = [[{ c: ' ' }, { c: ' ' }], []];

describe('handleStateUpdate - content preservation', () => {
  test('full update with no rows captured yet preserves existing content', () => {
    const existing = makeState({
      panes: [makePane({ content: nonEmptyContent })],
    });
    const update: StateUpdate = {
      type: 'full',
      state: makeState({ panes: [makePane({ content: [] })] }),
    };

    const result = handleStateUpdate(update, existing);
    expect(result).not.toBeNull();
    expect(result!.panes[0].content).toEqual(nonEmptyContent);
  });

  test('full update whose rows are all blank clears the pane (a `clear` during a resync)', () => {
    const existing = makeState({
      panes: [makePane({ content: nonEmptyContent })],
    });
    const update: StateUpdate = {
      type: 'full',
      state: makeState({ panes: [makePane({ content: emptyContent })] }),
    };

    const result = handleStateUpdate(update, existing);
    expect(result!.panes[0].content).toEqual(emptyContent);
  });

  test('full update with non-empty content replaces existing content', () => {
    const existing = makeState({
      panes: [makePane({ content: nonEmptyContent })],
    });
    const newContent = [[{ c: 'w' }, { c: 'o' }, { c: 'r' }, { c: 'l' }, { c: 'd' }]];
    const update: StateUpdate = {
      type: 'full',
      state: makeState({ panes: [makePane({ content: newContent })] }),
    };

    const result = handleStateUpdate(update, existing);
    expect(result).not.toBeNull();
    expect(result!.panes[0].content).toEqual(newContent);
  });

  test('full update without existing state uses new state as-is', () => {
    const update: StateUpdate = {
      type: 'full',
      state: makeState({ panes: [makePane({ content: emptyContent })] }),
    };

    const result = handleStateUpdate(update, null);
    expect(result).not.toBeNull();
    expect(result!.panes[0].content).toEqual(emptyContent);
  });
});

describe('applyDelta - content preservation', () => {
  test('a delta that empties every row clears the pane (what `clear` sends)', () => {
    // The erase arrives as its own %output before the prompt is redrawn, so
    // the delta legitimately blanks the whole pane; holding on to the old rows
    // here left them under the new prompt.
    const state = makeState({
      panes: [makePane({ content: nonEmptyContent })],
    });
    const blanked = Object.fromEntries(nonEmptyContent.map((_, i) => [i, [{ c: ' ' }]]));
    const result = applyDelta(
      state,
      wireDelta({
        seq: 1,
        panes: {
          '%0': { content: blanked },
        },
      }),
    );

    expect(result.panes[0].content).toEqual(nonEmptyContent.map(() => [{ c: ' ' }]));
  });

  test('delta with non-empty content updates normally', () => {
    const state = makeState({
      panes: [makePane({ content: nonEmptyContent })],
    });
    const newLine = [{ c: 'n' }, { c: 'e' }, { c: 'w' }];
    const result = applyDelta(
      state,
      wireDelta({
        seq: 1,
        panes: {
          '%0': { content: { 0: newLine } },
        },
      }),
    );

    expect(result.panes[0].content[0]).toEqual(newLine);
  });

  test('a row whose only change is its wrap mark takes the new mark', () => {
    // A command typed to the last column ended there, until the next key ran it on.
    const row = (w: boolean) => [...'ls -l'].map((c, i) => (i === 4 ? { c, w } : { c }));
    const state = makeState({ panes: [makePane({ width: 5, content: [row(false)] })] });
    const result = applyDelta(
      state,
      wireDelta({ seq: 1, panes: { '%0': { content: { 0: row(true) } } } }),
    );
    expect(result.panes[0].content[0][4].w).toBe(true);
  });
});

describe('applyDelta — window order', () => {
  test('an index-only window delta renumbers the window (a reorder moves its neighbours too)', () => {
    const state = makeState({
      windows: [
        { id: '@0', index: 1, name: 'a', active: true, window_type: 'tab' },
        { id: '@1', index: 2, name: 'b', active: false, window_type: 'tab' },
      ],
    });
    const delta = wireDelta({
      seq: 1,
      windows: { '@1': { index: 1, active_pane_id: '%9' }, '@0': { index: 2 } },
    });
    const next = applyDelta(state, delta);
    expect(next.windows.map((w) => [w.id, w.index])).toEqual([
      ['@0', 2],
      ['@1', 1],
    ]);
    expect(next.windows.find((w) => w.id === '@1')?.active_pane_id).toBe('%9');
  });
});

describe('applyDelta — active window and pane', () => {
  // `null` is "there is none any more"; absent is "unchanged". Read alike,
  // a client kept a closed window's pane as its active one.
  test('null clears the active window and pane; absent keeps them', () => {
    const state = makeState();
    const cleared = applyDelta(
      state,
      wireDelta({ seq: 2, active_window_id: null, active_pane_id: null }),
    );
    expect(cleared.active_window_id).toBeNull();
    expect(cleared.active_pane_id).toBeNull();

    const kept = applyDelta(state, wireDelta({ seq: 2 }));
    expect(kept.active_window_id).toBe('@0');
    expect(kept.active_pane_id).toBe('%0');
  });
});
