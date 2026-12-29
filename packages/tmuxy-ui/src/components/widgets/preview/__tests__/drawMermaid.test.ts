import { describe, expect, it } from 'vitest';
import { breakMath } from '../drawMermaid';

describe('breakMath', () => {
  it.each(['$$', '$$$', '$$$$', '$$$x\\$$$', 'a $$$$$ b'])('leaves no `$$` in %s', (chart) => {
    expect(breakMath(chart)).not.toMatch(/\$\$/);
  });

  it('keeps every character and a lone dollar', () => {
    expect(breakMath('$$$').replace(/\u200b/g, '')).toBe('$$$');
    expect(breakMath('cost $5')).toBe('cost $5');
  });
});
