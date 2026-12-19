/**
 * Cross-socket safety in `_lib`: when `$TMUX` names a different server from
 * `TMUX_SOCKET` (different name, path, or `TMUX_TMPDIR`), `_lib` drops
 * `TMUX_PANE` and `TMUXY_CALLER_PANE` and warns on stderr without touching
 * `--json` stdout.
 */

const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { SOCKET, scriptEnv, withScratchDir } = require('./helpers/env');
const { playedTmux, suite } = require('./helpers/seal');
const { startChild } = require('./helpers/start-child');

const LIB_PATH = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy/_lib');
const runShells = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);

function sourceLib(extraEnv = {}) {
  return withScratchDir('tmuxy-cross-sock-', (home) => {
    const script = [
      `source "${LIB_PATH}"`,
      'printf "TMUX=%s\\nTMUX_PANE=%s\\nTMUXY_CALLER_PANE=%s\\n" "${TMUX:-}" "${TMUX_PANE:-}" "${TMUXY_CALLER_PANE:-}"',
    ].join('\n');
    const res = startChild('spawnSync', 'bash', ['-c', script], {
      env: scriptEnv(home, extraEnv),
      encoding: 'utf8',
    });
    return {
      exitCode: res.status ?? 1,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
    };
  });
}

describe('cross-socket TMUX_PANE protection', () => {
  test('mismatched TMUX + TMUX_SOCKET drops TMUX_PANE and TMUXY_CALLER_PANE, warns on stderr, and keeps --json stdout valid', () => {
    const { exitCode, stdout, stderr, tmuxCalls } = runCLI(['pane', 'state', 'working', '--json'], {
      env: {
        TMUX: playedTmux('another-server'),
        TMUX_PANE: '%74',
        TMUXY_CALLER_PANE: '%74',
        MOCK_TMUX_PANE_PID: String(process.pid),
      },
    });
    expect(exitCode).toBe(1);
    const parsed = JSON.parse(stdout);
    expect(parsed).toMatchObject({ ok: false, code: 1 });
    expect(stderr).toContain('ignoring TMUX_PANE=%74');
    expect(stderr).toContain(`not of socket '${SOCKET}'`);
    expect(runShells(tmuxCalls)).toEqual([]);
  });

  test('same socket name in a different TMUX_TMPDIR drops TMUX_PANE and warns on stderr', () => {
    const foreignTmux = `/tmp/other-tmpdir/tmux-${process.getuid()}/${SOCKET},4242,0`;
    const { exitCode, stdout, stderr } = sourceLib({
      TMUX: foreignTmux,
      TMUX_PANE: '%12',
      TMUXY_CALLER_PANE: '%12',
    });
    expect(exitCode).toBe(0);
    expect(stdout).toBe('TMUX=\nTMUX_PANE=\nTMUXY_CALLER_PANE=\n');
    expect(stderr).toContain('ignoring TMUX_PANE=%12');
    expect(stderr).toContain(`/tmp/other-tmpdir/tmux-${process.getuid()}/${SOCKET}`);
  });

  test('full socket path (-S) keeps TMUX_PANE when exact path matches and drops it on mismatch', () => {
    const sockPath = path.join(suite().tmpdir, 'explicit.sock');
    const matched = sourceLib({
      TMUX_SOCKET: sockPath,
      TMUX: `${sockPath},11,0`,
      TMUX_PANE: '%5',
      TMUXY_CALLER_PANE: '%5',
    });
    expect(matched.exitCode).toBe(0);
    expect(matched.stdout).toContain('TMUX_PANE=%5\nTMUXY_CALLER_PANE=%5\n');
    expect(matched.stderr).toBe('');

    const otherPath = path.join(suite().tmpdir, 'sub', 'explicit.sock');
    const mismatched = sourceLib({
      TMUX_SOCKET: sockPath,
      TMUX: `${otherPath},11,0`,
      TMUX_PANE: '%5',
      TMUXY_CALLER_PANE: '%5',
    });
    expect(mismatched.exitCode).toBe(0);
    expect(mismatched.stdout).toBe('TMUX=\nTMUX_PANE=\nTMUXY_CALLER_PANE=\n');
    expect(mismatched.stderr).toContain('ignoring TMUX_PANE=%5');
  });

  test('matching TMUX + TMUX_SOCKET keeps TMUX_PANE with no warning', () => {
    const { exitCode, stdout, stderr } = sourceLib({
      TMUX: playedTmux(),
      TMUX_PANE: '%8',
      TMUXY_CALLER_PANE: '%8',
    });
    expect(exitCode).toBe(0);
    expect(stdout).toContain('TMUX_PANE=%8\nTMUXY_CALLER_PANE=%8\n');
    expect(stderr).toBe('');
  });

  test('TMUX unset + TMUX_SOCKET + TMUX_PANE keeps TMUX_PANE with no warning', () => {
    const { exitCode, stdout, stderr } = sourceLib({
      TMUX: '',
      TMUX_PANE: '%9',
      TMUXY_CALLER_PANE: '%9',
    });
    expect(exitCode).toBe(0);
    expect(stdout).toContain('TMUX_PANE=%9\nTMUXY_CALLER_PANE=%9\n');
    expect(stderr).toBe('');
  });

  test('only TMUXY_CALLER_PANE set on mismatch still drops it and warns', () => {
    const { exitCode, stdout, stderr } = sourceLib({
      TMUX: playedTmux('another-server'),
      TMUX_PANE: '',
      TMUXY_CALLER_PANE: '%21',
    });
    expect(exitCode).toBe(0);
    expect(stdout).toBe('TMUX=\nTMUX_PANE=\nTMUXY_CALLER_PANE=\n');
    expect(stderr).toContain('ignoring TMUX_PANE=%21');
  });
});
