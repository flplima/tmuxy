import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelScheduled, Generation, scheduleOnce } from '../generation';

describe('Generation', () => {
  it('keeps only the latest run current, and none after a teardown', () => {
    const runs = new Generation();
    const first = runs.next();
    expect(runs.isCurrent(first)).toBe(true);
    const second = runs.next();
    expect(runs.isCurrent(first)).toBe(false);
    expect(runs.isCurrent(second)).toBe(true);
    runs.invalidate();
    expect(runs.isCurrent(second)).toBe(false);
  });

  it('drops an answer that lands after a newer request', async () => {
    const runs = new Generation();
    const shown: string[] = [];
    const load = async (answer: Promise<string>) => {
      const run = runs.next();
      const value = await answer;
      if (runs.isCurrent(run)) shown.push(value);
    };
    let answerSlow = (_: string) => {};
    const slow = load(new Promise((resolve) => (answerSlow = resolve)));
    await load(Promise.resolve('new'));
    answerSlow('old');
    await slow;
    expect(shown).toEqual(['new']);
  });
});

describe('scheduleOnce', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs only the last call under a key, and leaves other keys alone', () => {
    const ran: string[] = [];
    const key = {};
    const other = {};
    scheduleOnce(key, 100, () => ran.push('first'));
    scheduleOnce(other, 100, () => ran.push('other'));
    vi.advanceTimersByTime(60);
    scheduleOnce(key, 100, () => ran.push('second'));
    vi.advanceTimersByTime(99);
    expect(ran).toEqual(['other']);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(['other', 'second']);
  });

  it('runs nothing once cancelled', () => {
    const fn = vi.fn();
    const key = {};
    scheduleOnce(key, 100, fn);
    cancelScheduled(key);
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
