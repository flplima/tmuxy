import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_SHEET, checkCssTokens, tokenErrors } from './css-tokens.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = 'packages/tmuxy-ui/src';
const THEMES = 'packages/tmuxy-ui/public/themes';

const theme = (dark, light = dark) =>
  `:root.theme-dark { ${dark} }\n:root.theme-light { ${light} }`;

const errorsFor = (css, extra = {}) =>
  tokenErrors({
    [BASE_SHEET]: ':root { --term-background: #000; --term-black: #000; }',
    [`${THEMES}/a.css`]: theme('--cursor: red;'),
    [`${THEMES}/b.css`]: theme('--cursor: blue;'),
    [`${SRC}/components/X.css`]: css,
    ...extra,
  });

describe('css tokens', () => {
  it('holds for the UI as it is', () => {
    const errors = [];
    checkCssTokens(ROOT, (e) => errors.push(e));
    expect(errors).toEqual([]);
  });

  it('refuses a property nothing declares, with or without a fallback', () => {
    const errors = errorsFor('.x { a: var(--terminal-bg, #000);\n b: var(--nope); }');
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('X.css:1 reads --terminal-bg');
    expect(errors[1]).toContain('X.css:2 reads --nope');
  });

  it('refuses a literal fallback on a token, and allows another token', () => {
    expect(errorsFor('.x { a: var(--term-background, #000); }')).toEqual([
      expect.stringContaining('gives the token --term-background a literal fallback'),
    ]);
    expect(errorsFor('.x { a: var(--cursor, red); }')).toHaveLength(1);
    expect(errorsFor('.x { a: var(--term-background, var(--term-black)); }')).toEqual([]);
  });

  it('refuses a theme-only token that a face lacks, outside its own file', () => {
    const partial = { [`${THEMES}/b.css`]: theme('--cursor: blue;', '') };
    expect(errorsFor('.x { a: var(--cursor); }', partial)).toEqual([
      expect.stringContaining('so does b.css (light)'),
    ]);
    const own = { [`${THEMES}/b.css`]: theme('--b: 1; --cursor: var(--b);') };
    expect(errorsFor('.x {}', own)).toEqual([]);
  });

  it('accepts what a script sets, and a fallback on it', () => {
    const script = {
      [`${SRC}/components/X.tsx`]: `
        el.style.setProperty('--a', '1');
        const style = { ['--b' as string]: 1, '--c': 2 };
        const NAME = '--d';
        const css = \`:root {
          --e: 1;
        }\`;`,
    };
    const css = '.x { a: var(--a, 0) var(--b) var(--c) var(--d) var(--e); }';
    expect(errorsFor(css, script)).toEqual([]);
  });

  it('reads scripts too, and checks a built name by its start', () => {
    const script = (body) => ({ [`${SRC}/components/X.ts`]: body });
    expect(errorsFor('', script('const a = `var(--term-${name})`;'))).toEqual([]);
    expect(errorsFor('', script('const a = `var(--tern-${name})`;'))).toHaveLength(1);
    expect(errorsFor('', script("const a = 'var(--gone)';"))).toHaveLength(1);
  });

  it('does not count a story’s declaration for the app', () => {
    const story = { [`${SRC}/stories/s.css`]: '.s { --only-story: 1; a: var(--only-story); }' };
    expect(errorsFor('.x { a: var(--only-story); }', story)).toEqual([
      expect.stringContaining('X.css:1 reads --only-story'),
    ]);
  });

  it('ignores comments', () => {
    expect(errorsFor('/* var(--gone) */ .x {}')).toEqual([]);
  });
});
