/**
 * What differs between the machines this suite runs on: CI is Linux, a
 * developer's is often a Mac, and a scenario is the same on both.
 */

const fs = require('fs');
const path = require('path');

const MAC = process.platform === 'darwin';

/** The key that opens a link on a click. */
const LINK_MODIFIER = MAC ? 'Meta' : 'Control';

/** The app shortcut on `letter`, as Playwright presses it (docs/DESKTOP.md, "App shortcuts"). */
const appChord = (letter) =>
  MAC ? `Meta+${letter.toLowerCase()}` : `Control+Shift+${letter.toUpperCase()}`;

/**
 * The bash a scenario runs: the system's, except on macOS, whose own is 3.2
 * (no `PS0`) and is killed when run from a copy. There it is one installed
 * beside it (Homebrew's).
 */
function bashPath() {
  if (!MAC) return '/bin/bash';
  const system = ['/bin', '/usr/bin'];
  const installed = (process.env.PATH ?? '')
    .split(path.delimiter)
    .filter((dir) => dir && !system.includes(dir))
    .map((dir) => path.join(dir, 'bash'))
    .find((bash) => fs.existsSync(bash));
  if (!installed)
    throw new Error('this scenario needs a newer bash than macOS has: brew install bash');
  return installed;
}

/** Copy a bash to `file`, so a shell runs under that name. */
function copyBashAs(file) {
  fs.copyFileSync(bashPath(), file);
  fs.chmodSync(file, 0o755);
}

module.exports = { LINK_MODIFIER, appChord, bashPath, copyBashAs };
