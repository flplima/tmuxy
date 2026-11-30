import { describe, expect, it } from 'vitest';
import { bareTimers, counted, verdict } from './bare-timers.mjs';

describe('the bare timer ratchet', () => {
  it('counts timer calls, not their types or the comments about them', () => {
    const text = [
      'let t: ReturnType<typeof setTimeout>;',
      '// setTimeout(() => {}, 0) in a comment',
      '/** setInterval(poll, 5) too */',
      't = setTimeout(run, 10);',
      'window.setInterval (poll, 10);',
      'scheduleOnce(key, 10, run);',
    ].join('\n');
    expect(bareTimers(text)).toBe(2);
  });

  it('covers the machines and infra, not their tests', () => {
    expect(counted('packages/tmuxy-ui/src/machines/actors/a.ts')).toBe(true);
    expect(counted('packages/tmuxy-ui/src/infra/b.tsx')).toBe(true);
    expect(counted('packages/tmuxy-ui/src/infra/__tests__/b.ts')).toBe(false);
    expect(counted('packages/tmuxy-ui/src/infra/generation.ts')).toBe(false);
    expect(counted('packages/tmuxy-ui/src/domain/ids.ts')).toBe(false);
  });

  it('fails above the ratchet and below it, and passes on it', () => {
    expect(verdict(16, 15)).toContain('over the 15 allowed');
    expect(verdict(14, 15)).toContain('lower bareTimers');
    expect(verdict(15, 15)).toBeNull();
  });
});
