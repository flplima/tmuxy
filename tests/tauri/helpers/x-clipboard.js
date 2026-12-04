/**
 * The X clipboard on the suite's display, owned by `xclip` the way an image
 * viewer or a screenshot tool owns it: it serves the selection until it is
 * stopped or another owner takes it.
 */

const { execFileSync, spawn } = require('child_process');
const { waitForCondition } = require('../../helpers/browser');

/** The clipboard's targets, as an app asking for them sees them. */
function clipboardTargets() {
  try {
    return execFileSync('xclip', ['-o', '-selection', 'clipboard', '-t', 'TARGETS'], {
      encoding: 'utf8',
      // Asked before the owner is up, xclip says the target is missing.
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).split('\n');
  } catch {
    return [];
  }
}

/**
 * Put `content` (a Buffer) on the clipboard as `type`, and resolve once the
 * clipboard offers it. Resolves to the call that gives the clipboard up.
 */
async function ownClipboard(content, type) {
  const owner = spawn('xclip', ['-quiet', '-selection', 'clipboard', '-t', type, '-i'], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  owner.stdin.end(content);
  await waitForCondition(
    null,
    async () => clipboardTargets().includes(type),
    10000,
    `the X clipboard to offer ${type}`,
  );
  return () => owner.kill();
}

module.exports = { ownClipboard };
