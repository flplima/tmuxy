/**
 * Drive `packages/tmuxy-cli/bin/tmuxy/reap-orphan-shells` with a scratch state
 * dir and a stubbed `ps`.
 *
 * The reaper only considers PIDs tmuxy recorded for the target socket. Running
 * against the real process table would not be repeatable (and Linux hosts with
 * a systemd user subreaper reparent orphans to the subreaper rather than
 * pid 1), so the stub supplies `ps -Ao pid=,ppid=,comm=` while real-reap tests
 * can still target a child process the test itself spawned.
 */

const { spawn, spawnSync } = require('child_process');
const { sealedEnv, SOCKET } = require('./env');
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

function sanitizeSocket(socket) {
  return socket.replace(/%/g, '%25').replace(/\//g, '%2F');
}

function ledgerPath(stateDir, socket = SOCKET) {
  return path.join(stateDir, 'reap-pids', `${sanitizeSocket(socket)}.pids`);
}

function writeLedger(stateDir, entries, socket = SOCKET) {
  const file = ledgerPath(stateDir, socket);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = entries.length ? `${entries.join('\n')}\n` : '';
  fs.writeFileSync(file, body);
  return file;
}

function readLedger(stateDir, socket = SOCKET) {
  const file = ledgerPath(stateDir, socket);
  if (!fs.existsSync(file)) return null;
  return fs
    .readFileSync(file, 'utf-8')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean);
}

/**
 * Run `reap-orphan-shells` with a stubbed `ps` and pre-populated ledger files.
 *
 * @param {object} [opts]
 * @param {string} [opts.ps]           Lines of `pid ppid comm`; `SELF` and
 *                                     `ANCESTOR` expand to the reaper and its
 *                                     parent pid.
 * @param {string[] | Record<string, string[]>} [opts.recorded]
 *                                     Ledger lines for the default socket, or a
 *                                     map of `{ [socket]: lines }`.
 * @param {string[]} [opts.args]       Reaper arguments (default: `['--dry-run']`).
 * @param {Record<string, string>} [opts.env] Extra environment variables.
 * @param {'self' | 'ancestor'} [opts.recordSelf]
 *                                     Append the reaper's own pid (`self`, via
 *                                     `exec`) or its parent's (`ancestor`) to
 *                                     the ledger just before running it.
 */
function runReaper({ ps = '', recorded = {}, args = ['--dry-run'], env = {}, recordSelf } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-reap-'));
  const stateDir = path.join(dir, 'state');
  try {
    const bySocket = Array.isArray(recorded) ? { [SOCKET]: recorded } : recorded;
    for (const [socket, entries] of Object.entries(bySocket)) {
      writeLedger(stateDir, entries, socket);
    }

    fs.writeFileSync(path.join(dir, 'table'), `${ps}\n`);
    const stub = path.join(dir, 'ps');
    fs.writeFileSync(
      stub,
      [
        '#!/bin/sh',
        'self=$PPID',
        'while up=$(/bin/ps -o ppid= -p "$self" | tr -d " ") &&',
        '  /bin/ps -o command= -p "$up" | grep -q reap-orphan-shells; do',
        '  self=$up',
        'done',
        'ancestor=$(/bin/ps -o ppid= -p "$self" | tr -d " ")',
        'sed -e "s/SELF/$self/g" -e "s/ANCESTOR/$ancestor/g" "$(dirname "$0")/table"',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const baseEnv = sealedEnv();
    const runEnv = sealedEnv({
      PATH: `${dir}:${baseEnv.PATH}`,
      TMUXY_STATE_DIR: stateDir,
      ...env,
    });
    const targetSocket = env.TMUX_SOCKET || SOCKET;
    const targetLedger = ledgerPath(stateDir, targetSocket);

    let result;
    if (recordSelf === 'self' || recordSelf === 'ancestor') {
      fs.mkdirSync(path.dirname(targetLedger), { recursive: true });
      const invoke =
        recordSelf === 'self' ? 'exec bash "$TMUXY_REAPER" "$@"' : 'bash "$TMUXY_REAPER" "$@"';
      const wrapper = path.join(dir, 'run-reaper.sh');
      fs.writeFileSync(
        wrapper,
        ['#!/usr/bin/env bash', 'printf "%s\\n" "$$" >> "$TMUXY_SELF_LEDGER"', invoke, ''].join(
          '\n',
        ),
        { mode: 0o755 },
      );
      result = spawnSync('bash', [wrapper, ...args], {
        encoding: 'utf-8',
        env: { ...runEnv, TMUXY_SELF_LEDGER: targetLedger, TMUXY_REAPER: REAPER },
      });
    } else {
      result = spawnSync('bash', [REAPER, ...args], {
        encoding: 'utf-8',
        env: runEnv,
      });
    }

    return {
      exitCode: result.status,
      stdout: (result.stdout || '').trim(),
      stderr: (result.stderr || '').trim(),
      ledger: readLedger(stateDir, targetSocket),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Spawn an isolated `sleep 60` process owned by the test so real SIGKILL
 * reaping can be asserted without touching any unrelated process.
 */
function spawnSleeper() {
  const child = spawn('sleep', ['60'], { env: sealedEnv() });
  const exited = new Promise((resolve) =>
    child.once('exit', (code, signal) => resolve({ code, signal })),
  );
  const cleanup = () => {
    try {
      child.kill('SIGKILL');
    } catch {
      // Already reaped.
    }
  };
  return { pid: child.pid, exited, cleanup };
}

module.exports = { readLedger, runReaper, spawnSleeper };
