import { describe, expect, it } from 'vitest';
import { testTitles, titleMatches } from './test-titles.mjs';

describe('testTitles', () => {
  it('reads the titles of it, test and describe calls, not other words of the file', () => {
    const text = [
      "// it('a commented-out one', () => {})",
      "describe('the group', () => {",
      "  it('does one thing', () => expect(log).toContain('a string in a body'));",
      "  test.only(\n    'wraps ' + 'and joins',\n    run,\n  );",
      "  it.each([['a', f(1)]])('handles %s', run);",
      "  emit('not a test');",
      "  describeE2E('Scenario: an E2E group', {}, run);",
      '});',
    ].join('\n');
    expect(testTitles('a.test.ts', text).sort()).toEqual([
      'Scenario: an E2E group',
      'does one thing',
      'handles %s',
      'the group',
      'wraps and joins',
    ]);
  });

  it('reads story names in a stories file alone', () => {
    const text = 'export const ClickingTakesTheFocus: Story = {};';
    expect(testTitles('A.stories.tsx', text)).toEqual(['ClickingTakesTheFocus']);
    expect(testTitles('A.tsx', text)).toEqual([]);
  });

  it('reads the Rust functions under a test attribute, and no others', () => {
    const text = [
      '#[test]\nfn plain() {}',
      '#[tokio::test(flavor = "multi_thread")]\n#[cfg(unix)]\n// why\nasync fn spawned() {}',
      'fn helper() {}',
      '#[cfg(test)]\nfn only_compiled_for_tests() {}',
    ].join('\n');
    expect(testTitles('a.rs', text)).toEqual(['plain', 'spawned']);
  });

  it('reads a test attribute over a line of many slashes in linear time', () => {
    const started = performance.now();
    expect(testTitles('a.rs', `#[test]\n${'//'.repeat(50_000)}x`)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('titleMatches', () => {
  it('wants the whole title, with … for what was cut', () => {
    expect(titleMatches('does one thing', 'does one thing')).toBe(true);
    expect(titleMatches('does one', 'does one thing')).toBe(false);
    expect(titleMatches('does one…', 'does one thing')).toBe(true);
    expect(titleMatches('…not clobber…', 'it does not clobber a size')).toBe(true);
    expect(titleMatches('does two…', 'does one thing')).toBe(false);
  });

  it('lets a tier tag and a run-time value go unsaid', () => {
    expect(titleMatches('switches tabs', 'switches tabs [nightly]')).toBe(true);
    expect(titleMatches('handles a drop', 'handles %s')).toBe(true);
    expect(titleMatches('handles a drop', 'refuses %s')).toBe(false);
  });
});
