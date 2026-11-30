/**
 * What a close's plugin guards were asked (`_guard_close` calls
 * `tmuxy plugin guard <event> <target>` on the verbs binary), and a machine
 * where no verbs binary can be found, as on the in-browser guests: the CLI
 * copied away from any build tree, and a PATH holding only the mock tmux and
 * the system's tools.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { MOCKS_DIR } = require('./env');
const { runCLI } = require('./run-cli');

const CLI_BIN = path.resolve(__dirname, '../../../packages/tmuxy-cli/bin');

/**
 * Run the CLI and read back the `plugin guard` calls the mock server got.
 *
 * @param {string[]} args - CLI arguments
 * @param {object} [opts] - runCLI's options; `opts.env` is added to
 * @returns {ReturnType<typeof runCLI> & { guards: string[] }}
 */
function runGuarded(args, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-guard-'));
  try {
    const log = path.join(dir, 'server.log');
    const result = runCLI(args, { ...opts, env: { MOCK_SERVER_LOG: log, ...opts.env } });
    const guards = fs.existsSync(log)
      ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
      : [];
    return { ...result, guards };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Run the CLI on a machine with no verbs binary to find.
 *
 * @param {string[]} args - CLI arguments
 * @param {Record<string, string>} [env] - Extra environment variables
 * @returns {ReturnType<typeof runCLI>}
 */
function runWithoutServer(args, env = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-no-server-'));
  try {
    const cliBin = path.join(root, 'packages', 'tmuxy-cli', 'bin');
    fs.cpSync(CLI_BIN, cliBin, { recursive: true });
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin);
    fs.symlinkSync(path.join(MOCKS_DIR, 'tmux'), path.join(bin, 'tmux'));
    return runCLI(args, {
      cli: path.join(cliBin, 'tmuxy-cli'),
      path: `${bin}:/usr/bin:/bin`,
      env,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = { runGuarded, runWithoutServer };
