/**
 * Drive `packages/tmuxy-cli/bin/tmuxy/reap-orphan-shells` with a stubbed `ps`.
 *
 * The reaper's whole risk is *which* processes it selects — it sends SIGKILL,
 * so a shell someone is using must never match. Running it against the real
 * process table would assert nothing repeatable, so the stub supplies the
 * process table and each process's environment, and the run stays in
 * `--dry-run`: the selection is observable and no signal is sent to anything.
 */

const { execFileSync } = require('child_process');
const { sealedEnv } = require('./env');
const { suite } = require('./seal');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REAPER = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'packages',
  'tmuxy-cli',
  'bin',
  'tmuxy',
  'reap-orphan-shells',
);

/**
 * What tmux puts in `TMUX` for a pane's shell on a server: the socket's path,
 * the server's pid and the session's index. The run's own socket by default.
 *
 * @param {number} serverPid
 * @param {string} [socket]  A socket name or path.
 * @returns {string}
 */
function tmuxOf(serverPid, socket = suite().socket) {
  const socketPath = socket.includes('/')
    ? socket
    : path.join(suite().tmpdir, `tmux-${process.getuid()}`, socket);
  return `${socketPath},${serverPid},0`;
}

/**
 * @param {string} psOutput  Lines of `pid ppid time comm`, as `ps` would print
 *                           them; `SELF` stands for the reaper's own pid.
 * @param {string[]} args    Reaper arguments; defaults to a dry run.
 * @param {Record<string, string>} tmux  The `TMUX` each pid was started with
 *                           (see {@link tmuxOf}); `any` is every other pid's,
 *                           and with no `any` a pid not named has none.
 * @returns {string}         Trimmed stdout.
 */
function runReaper(psOutput, args = ['--dry-run'], tmux = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-reap-'));
  try {
    // `ps -E … -p <pid>` is how the reaper reads a process's environment on
    // macOS, and the stub answers it the same way, so Linux's /proc is never
    // read. Any other call gets the table, whatever it asked for, which keeps
    // the fixtures readable: a line is exactly the four columns the script
    // asks for. The reaper reads the table through `< <(ps …)`, which bash 5
    // runs as its own child and bash 3.2 (macOS's) inside a subshell of its
    // own, a fork with the same command line: the reaper is the topmost
    // process above the stub running the script.
    for (const [pid, value] of Object.entries(tmux)) {
      fs.writeFileSync(path.join(dir, `env.${pid}`), `/bin/zsh TMUX=${value} HOME=/x\n`);
    }
    fs.writeFileSync(path.join(dir, 'table'), `${psOutput}\n`);
    const stub = path.join(dir, 'ps');
    fs.writeFileSync(
      stub,
      [
        '#!/bin/sh',
        'case " $* " in',
        '  *" -E "*)',
        '    for pid; do :; done',
        `    for f in "${dir}/env.$pid" "${dir}/env.any"; do`,
        '      [ -f "$f" ] && exec cat "$f"',
        '    done',
        '    exit 0',
        '    ;;',
        'esac',
        'self=$PPID',
        'while up=$(/bin/ps -o ppid= -p "$self" | tr -d " ") &&',
        '  /bin/ps -o command= -p "$up" | grep -q reap-orphan-shells; do',
        '  self=$up',
        'done',
        `sed "s/SELF/$self/" "${dir}/table"`,
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
    return execFileSync('bash', [REAPER, ...args], {
      encoding: 'utf-8',
      env: sealedEnv({ PATH: `${dir}:${sealedEnv().PATH}` }),
    }).trim();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { runReaper, tmuxOf };
