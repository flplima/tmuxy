import { describe, expect, it } from 'vitest';
import { counted, measure, verdict, versionEarlyReturns } from './version-skips.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('the version early-return ratchet', () => {
  it('counts tmux version early returns and ignores comments and boolean helpers', () => {
    const text = [
      '// if (tmuxOlderThan(3, 4)) return;',
      '/* if (!tmuxKeepsPromptMarks(ctx)) return; */',
      'if (!tmuxOlderThan(3, 4)) return false;',
      'if (tmuxOlderThan(3, 3)) return;',
      'if (await refusedOnOldTmux()) return;',
      'if (!tmuxKeepsPromptMarks(ctx)) return;',
    ].join('\n');
    expect(versionEarlyReturns(text)).toBe(3);
  });

  it('covers test files under tests/, not helpers', () => {
    expect(counted('tests/7-regression-bugs-b.test.js')).toBe(true);
    expect(counted('tests/helpers/tmux-socket.js')).toBe(false);
    expect(counted('bin/ci/version-skips.mjs')).toBe(false);
  });

  it('fails above and below the ratchet, and passes on it', () => {
    expect(verdict(6, 5)).toContain('over the 5 allowed');
    expect(verdict(4, 5)).toContain('lower versionEarlyReturns');
    expect(verdict(5, 5)).toBeNull();
  });

  it('accounts for every current version early-return site in tests/', () => {
    expect(measure(ROOT)).toEqual({
      'tests/1-input-interaction-prompts.test.js': 1,
      'tests/3-rendering-protocols-browser.test.js': 2,
      'tests/3-rendering-protocols-links.test.js': 1,
      'tests/7-regression-bugs-b.test.js': 1,
    });
  });
});
