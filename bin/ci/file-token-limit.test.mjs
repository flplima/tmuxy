import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkFileTokenLimit } from './file-token-limit.mjs';

describe('the file size cap', () => {
  it('warns past 85% of the cap and fails past the cap', () => {
    const root = mkdtempSync(join(tmpdir(), 'token-limit-'));
    const sizes = { 'small.md': 17000, 'near.md': 17001, 'full.md': 20000, 'over.md': 20001 };
    for (const [name, bytes] of Object.entries(sizes)) {
      writeFileSync(join(root, name), 'a'.repeat(bytes));
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '.'], { cwd: root });
    const errors = [];
    const warnings = [];
    checkFileTokenLimit(
      root,
      (e) => errors.push(e),
      (w) => warnings.push(w),
    );
    rmSync(root, { recursive: true, force: true });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('over.md');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('2 file(s) past 85%');
    expect(warnings[0]).not.toContain('small.md');
  });
});
