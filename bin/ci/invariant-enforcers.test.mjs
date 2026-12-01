import { describe, expect, it, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkInvariantEnforcers, citations } from './invariant-enforcers.mjs';

let root;
afterEach(() => root && rmSync(root, { recursive: true, force: true }));

function errorsOf(rows, ratchets = {}) {
  root = mkdtempSync(join(tmpdir(), 'enforcers-'));
  const limits = { invariantsUncovered: 0, featuresUncovered: 0, featuresFileOnly: 0, ...ratchets };
  const files = {
    'bin/ci/ratchets.json': JSON.stringify({ enforcers: limits }),
    'docs/INVARIANTS.md': rows.invariants ?? '',
    'docs/FEATURES.md': rows.features ?? '',
    'tests/a.test.js': "// mentions: holds nothing\ntest('holds the claim', () => {});",
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  const errors = [];
  checkInvariantEnforcers(root, (e) => errors.push(e));
  return errors;
}

describe('the enforcer check', () => {
  it('accepts a cited title the file declares', () => {
    expect(errorsOf({ invariants: '| A1 | x | `a.test.js › holds the claim` |' })).toEqual([]);
  });

  it('refuses words the file only mentions, and a file nothing tracks', () => {
    const [mention, gone] = errorsOf({
      invariants: '| A1 | x | `a.test.js › holds nothing` |\n| A2 | x | `b.test.js` |',
    });
    expect(mention).toContain('A1: `a.test.js › holds nothing` is no test');
    expect(gone).toContain('A2: `b.test.js` names no tracked file');
  });

  it('holds the uncovered and file-only counts to the ratchets, both ways', () => {
    const rows = { invariants: '| A1 | x | — |', features: '| T1 | x | `tests/a.test.js` |' };
    expect(errorsOf(rows).map((e) => e.match(/over|down/)?.[0])).toEqual(['over', 'over']);
    rmSync(root, { recursive: true, force: true });
    expect(errorsOf(rows, { invariantsUncovered: 1, featuresFileOnly: 1 })).toEqual([]);
    rmSync(root, { recursive: true, force: true });
    const [fell] = errorsOf(rows, { invariantsUncovered: 2, featuresFileOnly: 1 });
    expect(fell).toContain('lower enforcers.invariantsUncovered');
  });

  it('reuses the file named before a bare title', () => {
    expect(citations('`a.test.js › one`, `› two` (`can_replay`)')).toEqual([
      { file: 'a.test.js', title: 'one' },
      { file: 'a.test.js', title: 'two' },
    ]);
  });
});
