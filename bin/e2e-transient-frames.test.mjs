import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  findTransientAnomalies,
  isPhantomTabLabel,
  watchTransientFrames,
} = require('../tests/helpers/transient-frames.js');

/** A healthy animation-frame sample, with optional overrides for bad frames. */
function frame(overrides = {}) {
  return {
    frame: 1,
    t: 16,
    visiblePanes: 1,
    collapsedPanes: [],
    activePaneId: '%0',
    activeTextLen: 42,
    minPaneOpacity: 1,
    dimClasses: [],
    tabCount: 1,
    tabLabels: ['bash'],
    ...overrides,
  };
}

describe('transient-frame anomaly detection', () => {
  it('returns no anomalies for healthy frames', () => {
    const samples = [
      frame({ frame: 1, t: 0 }),
      frame({ frame: 2, t: 16, minPaneOpacity: 0.95 }),
      frame({ frame: 3, t: 32, tabCount: 2, tabLabels: ['bash', 'vim'] }),
    ];
    expect(
      findTransientAnomalies(samples, { expectNonEmpty: true, forbidDim: true, maxTabs: 2 }),
    ).toEqual([]);
  });

  it('flags a bare window when every pane vanishes for a frame', () => {
    const samples = [
      frame({ frame: 1, t: 0 }),
      frame({ frame: 2, t: 16, visiblePanes: 0, activePaneId: null, activeTextLen: 0 }),
      frame({ frame: 3, t: 32 }),
    ];
    const anomalies = findTransientAnomalies(samples, { expectNonEmpty: true, forbidDim: true });
    expect(anomalies.map((a) => [a.kind, a.frame])).toEqual([['bareWindow', 2]]);
    expect(findTransientAnomalies(samples, { allowBareWindow: true })).toEqual([]);
  });

  it('flags a collapsed pane whose box shrank below the floor', () => {
    const samples = [frame({ frame: 1, t: 0 }), frame({ frame: 2, t: 16, collapsedPanes: ['%3'] })];
    const anomalies = findTransientAnomalies(samples);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ kind: 'collapsedPane', frame: 2, t: 16 });
    expect(anomalies[0].detail).toContain('%3');
  });

  it('flags an empty active pane only when expectNonEmpty is set', () => {
    const samples = [
      frame({ frame: 1, t: 0, activeTextLen: 20 }),
      frame({ frame: 2, t: 16, activePaneId: '%2', activeTextLen: 0 }),
      frame({ frame: 3, t: 32, activePaneId: '%2', activeTextLen: 25 }),
    ];
    expect(findTransientAnomalies(samples)).toEqual([]);
    const anomalies = findTransientAnomalies(samples, { expectNonEmpty: true });
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ kind: 'emptyPane', frame: 2, t: 16 });
    expect(anomalies[0].detail).toContain('%2');
  });

  it('flags an unexpected dim by opacity or dim class when forbidDim is set', () => {
    const samples = [
      frame({ frame: 1, t: 0, minPaneOpacity: 1 }),
      frame({ frame: 2, t: 16, minPaneOpacity: 0.7 }),
      frame({ frame: 3, t: 32, minPaneOpacity: 1, dimClasses: ['pane-inactive'] }),
    ];
    expect(findTransientAnomalies(samples)).toEqual([]);
    const anomalies = findTransientAnomalies(samples, { forbidDim: true });
    expect(anomalies.map((a) => [a.kind, a.frame])).toEqual([
      ['dimmedPane', 2],
      ['dimmedPane', 3],
    ]);
  });

  it('flags phantom tabs over maxTabs or carrying internal chrome names', () => {
    expect(isPhantomTabLabel('__tmuxy_stash')).toBe(true);
    expect(isPhantomTabLabel('__sidebar-right')).toBe(true);
    expect(isPhantomTabLabel('float')).toBe(true);
    expect(isPhantomTabLabel('sidebar-left')).toBe(true);
    expect(isPhantomTabLabel('')).toBe(true);
    expect(isPhantomTabLabel('bash')).toBe(false);
    expect(isPhantomTabLabel('Tab 1')).toBe(false);

    const overMax = [
      frame({ frame: 1, t: 0, tabCount: 1, tabLabels: ['bash'] }),
      frame({ frame: 2, t: 16, tabCount: 2, tabLabels: ['bash', 'zsh'] }),
    ];
    expect(findTransientAnomalies(overMax, { maxTabs: 1 }).map((a) => [a.kind, a.frame])).toEqual([
      ['phantomTab', 2],
    ]);

    const chromeLeak = [
      frame({ frame: 1, t: 0, tabCount: 1, tabLabels: ['bash'] }),
      frame({ frame: 2, t: 16, tabCount: 2, tabLabels: ['bash', '__tmuxy_stash'] }),
      frame({ frame: 3, t: 32, tabCount: 2, tabLabels: ['bash', 'float'] }),
    ];
    expect(findTransientAnomalies(chromeLeak).map((a) => [a.kind, a.frame])).toEqual([
      ['phantomTab', 2],
      ['phantomTab', 3],
    ]);
  });
});

describe('watchTransientFrames browser driver', () => {
  function mockPage(recorded) {
    let calls = 0;
    return {
      evaluate: async () => {
        calls += 1;
        if (calls === 1) return undefined;
        return { frames: recorded.length, samples: recorded };
      },
    };
  }

  it('returns observed frames, samples and anomalies on stop', async () => {
    const recorded = [
      frame({ frame: 1, t: 0 }),
      frame({ frame: 2, t: 16, activeTextLen: 0 }),
      frame({ frame: 3, t: 32 }),
    ];
    const watcher = await watchTransientFrames(mockPage(recorded), { expectNonEmpty: true });
    const result = await watcher.stop();
    expect(result.frames).toBe(3);
    expect(result.samples).toHaveLength(3);
    expect(result.anomalies.map((a) => [a.kind, a.frame])).toEqual([['emptyPane', 2]]);
  });

  it('rejects when fewer than 2 frames were observed', async () => {
    const watcher = await watchTransientFrames(mockPage([frame({ frame: 1, t: 0 })]));
    await expect(watcher.stop()).rejects.toThrow(/observed only 1 frame/);
  });
});
