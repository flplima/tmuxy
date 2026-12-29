const { runCLI } = require('./helpers/run-cli');
const { SOCKET } = require('./helpers/env');

describe('tmuxy pane state', () => {
  /** A caller that really runs in pane %3: its pane's process is the suite's. */
  const IN_PANE_3 = { TMUX_PANE: '%3', MOCK_TMUX_PANE_PID: String(process.pid) };
  const runShells = (tmuxCalls) => tmuxCalls.filter((call) => call.args[0] === 'run-shell');

  test('pane state clear unsets the option', () => {
    const { exitCode, tmuxCalls } = runCLI(['pane', 'state', 'clear', '%3'], { env: IN_PANE_3 });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls).map((call) => call.args)).toEqual([
      ['run-shell', `TMUX_PANE=%3 tmux -L ${SOCKET} -u set-option -p -u -t '%3' @tmuxy-pane-state`],
    ]);
  });

  // The screen rules change a state only while it equals their note of the
  // one they last wrote: the note goes first, so no declared word is theirs.
  test("a declared state takes the screen rules' note off, then sets the state", () => {
    const { exitCode, tmuxCalls } = runCLI(['pane', 'state', 'working'], { env: IN_PANE_3 });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls).map((call) => call.args)).toEqual([
      [
        'run-shell',
        `TMUX_PANE=%3 tmux -L ${SOCKET} -u set-option -p -u -t '%3' @tmuxy-rules-state \\; set-option -p -t '%3' @tmuxy-pane-state 'working'`,
      ],
    ]);
  });

  // A send into another pane is refused while that pane needs the user: a
  // caller that could lower another pane's needs-input could then type
  // into the prompt it guards.
  test("pane state sets only the caller's own pane, and explain reads any", () => {
    const other = runCLI(['pane', 'state', 'idle', '%5', '--json'], { env: IN_PANE_3 });
    expect(other.exitCode).toBe(1);
    expect(JSON.parse(other.stdout)).toEqual({
      ok: false,
      error: "a pane's state is its own to set (you are in %3)",
      code: 1,
    });
    expect(runShells(other.tmuxCalls)).toEqual([]);

    const claimed = runCLI(['pane', 'state', 'idle'], {
      env: { TMUX_PANE: '%5', MOCK_TMUX_PANE_PID: '999999' },
    });
    expect(claimed.exitCode).toBe(1);
    expect(claimed.stderr).toContain('run this inside the pane whose state it is');
    expect(runShells(claimed.tmuxCalls)).toEqual([]);

    // From no pane at all the CLI acts on the pane in view: not the caller's.
    const nowhere = runCLI(['pane', 'state', 'clear'], { env: { TMUX_PANE: '' } });
    expect(nowhere.exitCode).toBe(1);
    expect(runShells(nowhere.tmuxCalls)).toEqual([]);

    const explained = runCLI(['pane', 'state', 'explain', '%5'], { env: IN_PANE_3 });
    expect(explained.exitCode).toBe(0);
    expect(explained.stdout).toContain('state-explain %5');
  });

  // Core reads the exact word: `needs_input` written to tmux would show no
  // question, send no push and never be cleared by the screen corrector.
  test.each(['needs_input', 'Needs-Input', 'working|idle', 'busy'])(
    'pane state %j is a bad command line and writes nothing',
    (word) => {
      const { exitCode, stderr, tmuxCalls } = runCLI(['pane', 'state', word, '%3']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain(`unknown pane state '${word}'`);
      expect(tmuxCalls).toEqual([]);
    },
  );
});
