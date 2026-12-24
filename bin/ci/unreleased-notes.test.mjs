import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkUnreleasedNotes, neededVersion } from './unreleased-notes.mjs';

describe('notes on what a release does not have yet', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  const errorsIn = (page) => {
    dir = mkdtempSync(join(tmpdir(), 'tmuxy-notes-'));
    mkdirSync(join(dir, 'docs/wiki'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.2.0' }));
    writeFileSync(join(dir, 'docs/wiki/Page.md'), page);
    const errors = [];
    checkUnreleasedNotes(dir, (e) => errors.push(e));
    return errors;
  };

  it('are refused when the next release makes them false, naming the line', () => {
    const errors = errorsIn('Fine.\n\n_On main, not in a release yet._\n| `x` **(main)** |\n');
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('docs/wiki/Page.md:3 ');
    expect(errors[0]).toContain('Needs a version after 1.2.0.');
  });

  it('pass when they name the version', () => {
    expect(errorsIn(`Paste images. _${neededVersion('1.2.0')}_\n`)).toEqual([]);
  });
});
