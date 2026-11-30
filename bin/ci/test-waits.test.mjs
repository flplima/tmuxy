import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { waitUntil, settled } = createRequire(import.meta.url)('../../tests/helpers/wait.js');

/** A read that gives `values` in turn, then the last one for good. */
function readings(...values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

describe('waitUntil', () => {
  it('keeps looking through "not yet" and returns what it found', async () => {
    await expect(waitUntil(readings(false, null, 0, 'found'))).resolves.toBe('found');
  });

  it('past its deadline names what it waited for and what it last saw', async () => {
    await expect(waitUntil(() => 0, { what: 'two panes', deadline: 150 })).rejects.toThrow(
      /^waited for two panes, last saw 0 \(\d+ms/,
    );
  });

  it('shows what `saw` reports, and asks a described failure at the time', async () => {
    const wait = waitUntil(() => false, {
      what: async () => 'the second pane',
      saw: () => 'only %1',
      deadline: 150,
    });
    await expect(wait).rejects.toThrow('waited for the second pane, last saw only %1');
  });
});

describe('settled', () => {
  it('returns the reading that held still, not the ones it passed through', async () => {
    const read = readings([1], [1, 2], [1, 2, 3]);
    await expect(settled(read, { stableFor: 150 })).resolves.toEqual([1, 2, 3]);
  });

  it('starts over when a reading that looked still changes', async () => {
    await expect(settled(readings('a', 'a', 'b'), { stableFor: 250 })).resolves.toBe('b');
  });

  it('fails on a reading that never holds still, naming it and the last one', async () => {
    let n = 0;
    const wait = settled(() => ++n, { what: 'the count', stableFor: 200, deadline: 400 });
    await expect(wait).rejects.toThrow(
      /^waited for the count to hold still for 200ms, last saw \d+ /,
    );
  });
});
