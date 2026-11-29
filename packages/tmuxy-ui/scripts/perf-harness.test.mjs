import { describe, expect, it } from 'vitest';
import { INTERACTIONS, parseOnly, runInteractions } from './lib/perf-harness.mjs';

/**
 * A page that answers every probe at once: what is under test is which
 * interactions run and what is kept, not the latency the probes read.
 */
function fakeAdapter() {
  return {
    install: async () => {},
    evaluate: async () => 0,
    press: async () => {},
    type: async () => {},
    wait: async () => {},
    clickActivePane: async () => {},
    arm: async () => ({ settle: async () => 12 }),
  };
}

describe('parseOnly', () => {
  it('reads a comma-separated list, and null as every interaction', () => {
    expect(parseOnly(null)).toBeNull();
    expect([...parseOnly('key-echo, key-burst')]).toEqual(['key-echo', 'key-burst']);
  });

  it('refuses a name the run does not know, so a typo is not a run of nothing', () => {
    expect(() => parseOnly('key-ecko')).toThrow(/unknown interaction key-ecko/);
    expect(() => parseOnly(',')).toThrow(/unknown interaction/);
    expect([...parseOnly('attach', [...INTERACTIONS, 'attach'])]).toEqual(['attach']);
  });
});

describe('runInteractions', () => {
  it('measures only the interactions --only names', async () => {
    const results = await runInteractions(fakeAdapter(), {
      samples: 2,
      only: parseOnly('key-echo,key-burst'),
    });
    expect(results.map((r) => r.name)).toEqual(['key-echo', 'key-burst']);
    expect(results.every((r) => r.samples === 2)).toBe(true);
  });

  it('keeps what it measured before an interaction throws', async () => {
    const results = [];
    // The page goes away during key-burst: the first Control+u clears the
    // line after key-echo, the second follows key-burst's warm-up.
    const adapter = fakeAdapter();
    let clears = 0;
    const press = adapter.press;
    adapter.press = async (key) => {
      if (key === 'Control+u' && ++clears > 2) throw new Error('the page went away');
      return press(key);
    };
    await expect(
      runInteractions(adapter, { samples: 2, only: parseOnly('key-echo,key-burst'), results }),
    ).rejects.toThrow('the page went away');
    expect(results.map((r) => r.name)).toEqual(['key-echo']);
    expect(results[0].samples).toBe(2);
  });
});
