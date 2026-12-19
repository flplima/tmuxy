/**
 * A caller's `TMUX_PANE` is a pane of the server its `$TMUX` names. Working on
 * one tmuxy from inside another (`TMUX_SOCKET=tmuxy-dev tmuxy pane kill` from a
 * live pane) inherits both, and the same `%N` on the named socket is somebody
 * else's pane: the CLI must never act on it.
 */

const { runCLI } = require('./helpers/run-cli');
const { SOCKET } = require('./helpers/env');
const { playedTmux } = require('./helpers/seal');

const runShells = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);

describe("the caller's pane and the socket", () => {
  test.each([
    ['pane', 'kill'],
    ['tab', 'kill'],
    ['pane', 'split'],
  ])('%s %s with no target leaves alone the pane another server gave its id', (...args) => {
    const { exitCode, stderr, tmuxCalls } = runCLI(args, {
      env: {
        TMUX: playedTmux('another-server'),
        TMUX_PANE: '%74',
        MOCK_TMUX_PANE_PID: String(process.pid),
      },
    });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls).join('\n')).not.toContain('%74');
    expect(stderr).toContain(`ignoring TMUX_PANE=%74`);
    expect(stderr).toContain(`not of socket '${SOCKET}'`);
  });

  test("keeps the caller's pane when $TMUX names the socket it talks to", () => {
    const { exitCode, stderr, tmuxCalls } = runCLI(['pane', 'kill'], {
      env: {
        TMUX: playedTmux(),
        TMUX_PANE: '%74',
        MOCK_TMUX_PANE_PID: String(process.pid),
      },
    });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls)).toEqual([`TMUX_PANE=%74 tmux -L ${SOCKET} -u killp -t %74`]);
    expect(stderr).not.toContain('ignoring TMUX_PANE');
  });
});
