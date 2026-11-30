/**
 * Hold the mock tmux's `@tmuxy-pane-state` read (MOCK_TMUX_STATE_HOLD): the
 * reader blocks on a FIFO until it is let go, so a test can keep a hook's job
 * inside its lock without a timed wait.
 */

const fs = require('fs');
const { execFileSync } = require('child_process');
const { sealedEnv } = require('./env');

/** A FIFO at `hold`: every state read the mock answers blocks on it. */
function holdStateReads(hold) {
  execFileSync('mkfifo', [hold], { env: sealedEnv() });
}

/**
 * Let go of the read held on `hold`, and of every read after it. Opened for
 * reading and writing, a FIFO never blocks its opener, and unlinked first,
 * no later read finds it: the byte frees the one held read.
 */
function releaseStateReads(hold) {
  const fd = fs.openSync(hold, fs.constants.O_RDWR);
  fs.rmSync(hold, { force: true });
  fs.writeSync(fd, '\n');
  fs.closeSync(fd);
}

module.exports = { holdStateReads, releaseStateReads };
