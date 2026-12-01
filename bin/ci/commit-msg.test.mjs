import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { problems, pullRequestMessages, rules } from './commit-msg.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RULES = { layers: ['unit-tests', 'none'], ids: new Set(['A1', 'S2']) };
const check = (message) => problems(message, RULES);

describe('the commit message tags', () => {
  it('reads the layers and the invariant rows the repo has today', () => {
    const { layers, ids } = rules(ROOT);
    expect(layers.sort()).toEqual([
      'WebKit',
      'cli',
      'e2e',
      'harness',
      'none',
      'rust-tests',
      'storybook-probe',
      'unit-tests',
    ]);
    expect(ids.has('A1') && ids.has('L1')).toBe(true);
  });

  it('wants [missed-by:] in a 🐛 subject, and only there', () => {
    expect(check('🐛 a fix [missed-by: none]')).toEqual([]);
    expect(check('✨ a feature')).toEqual([]);
    expect(check('🐛 a fix')).toHaveLength(1);
    expect(check('🐛 a fix\n\n[missed-by: none]')).toHaveLength(1);
    expect(check('🐛 mentions `[missed-by: none]`')).toHaveLength(1);
  });

  it('refuses a layer and an invariant that do not exist', () => {
    expect(check('🐛 a fix [missed-by: vibes]')[0]).toContain('is no layer');
    expect(check('🐛 a fix [missed-by: none] [invariant: A1, S2]')).toEqual([]);
    expect(check('✨ x\n\nsee [invariant: Z9]')[0]).toContain('Z9');
    expect(check('📝 the `[invariant: <id>]` tag')).toEqual([]);
  });

  it('skips what git strips from the message', () => {
    const message = [
      '# a comment',
      '🐛 a fix [missed-by: none]',
      '# [invariant: Z9]',
      '# ------------------------ >8 ------------------------',
      'diff [invariant: Z9]',
    ].join('\n');
    expect(check(message)).toEqual([]);
  });

  it('judges a pull request by its title, and by its commit when it has one', () => {
    const env = { PR_TITLE: 'a title', PR_COMMITS: '1', PR_HEAD_SHA: 'abc' };
    expect(pullRequestMessages(env, (sha) => `of ${sha}`).map(([, m]) => m)).toEqual([
      'a title',
      'of abc',
    ]);
    expect(pullRequestMessages({ ...env, PR_COMMITS: '2' }, () => 'x')).toHaveLength(1);
    expect(() => pullRequestMessages({}, () => 'x')).toThrow('PR_TITLE');
  });
});
