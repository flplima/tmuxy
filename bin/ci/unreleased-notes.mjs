/**
 * A wiki page says which version a new feature needs ("Needs a version after
 * 0.1.16"), which stays true. "Not in a release yet" is false from the next
 * release on, and nobody goes back to take it out.
 *
 * Part of the policy check (bin/ci/policy.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';

const STALE = /not in a release yet|\*\*\(main\)\*\*|\bon main\b/i;

/** The note that stays true, for a feature no release up to `version` has. */
export const neededVersion = (version) => `Needs a version after ${version}.`;

/** The policy check (bin/ci/policy.mjs). */
export function checkUnreleasedNotes(root, addError) {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const wiki = path.join(root, 'docs/wiki');
  for (const name of fs.readdirSync(wiki).filter((file) => file.endsWith('.md'))) {
    const lines = fs.readFileSync(path.join(wiki, name), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (STALE.test(line)) {
        addError(
          `[unreleased-note] docs/wiki/${name}:${i + 1} goes stale at the next release. Write "${neededVersion(version)}" instead.`,
        );
      }
    });
  }
}
