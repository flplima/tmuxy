/**
 * A bad command line is exit 2, under the contract (`tmuxy --help`, "Exit
 * codes"): an argument a command does not take, an option missing its
 * value, a duration it cannot read. Nothing reaches tmux, and under `--json`
 * the failure is one object on stdout. And a command's own words are its
 * own: `--json` and `-j` among them are not the CLI's.
 */

const fs = require('fs');
const { runCLI } = require('./helpers/run-cli');

const runShells = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);

describe('a bad command line is exit 2', () => {
  test.each([
    [['pane', 'zoom', 'x'], 'takes no arguments'],
    [['pane', 'zoom', '--bogus'], 'takes no arguments'],
    [['pane', 'break', '%9'], 'takes no arguments'],
    [['tab', 'rename', 'a', 'b'], 'one name'],
    [['tab', 'kill', 'a', 'b'], 'one tab'],
    [['pane', 'kill', '%1', '%2'], 'one pane'],
    [['pane', 'queue', '-t'], '-t needs a pane'],
    [['pane', 'paste', '-t'], '-t needs a pane'],
    [['pane', 'send', '-t'], '-t needs a pane'],
    [['pane', 'float', '--width'], '--width needs'],
    [['pane', 'wait', '%0', '--for', '1h30m'], "not a duration: '1h30m'"],
  ])('%j', (args, error) => {
    const { stdout, stderr, exitCode, tmuxCalls } = runCLI([...args, '--json']);
    expect({ exitCode, stderr }).toEqual({ exitCode: 2, stderr: '' });
    const answer = JSON.parse(stdout);
    expect(answer).toMatchObject({ ok: false, code: 2 });
    expect(answer.error).toContain(error);
    expect(runShells(tmuxCalls)).toEqual([]);
  });

  // A leading 0 read as octal: `08s` was "value too great for base".
  test('a duration with a leading zero is decimal', () => {
    const { exitCode, stderr } = runCLI(['pane', 'wait', '%4', '--for', '08s'], {
      env: { MOCK_TMUX_PANE_DEAD: '1', MOCK_TMUX_PANE_DEAD_STATUS: '0' },
    });
    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
  });
});

describe('the words of a command run without `--`', () => {
  test('pane run keeps -j and --json for its command', () => {
    const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'run', 'make', '-j', '4', '--json']);
    expect(exitCode).toBe(0);
    expect(stdout).toBe('%99\n');
    const [split] = runShells(tmuxCalls);
    const wrapper = /'bash ([^']*\/run\.sh)'/.exec(split)[1];
    try {
      expect(fs.readFileSync(wrapper, 'utf8')).toContain('make -j 4 --json \n');
    } finally {
      fs.rmSync(wrapper.replace(/\/run\.sh$/, ''), { recursive: true, force: true });
    }
  });

  test('the options before the command are still the CLI’s', () => {
    const { stdout, exitCode } = runCLI(['pane', 'run', '--json', '--label', 'b', 'make', '-j']);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ ok: true, paneId: '%99' });
  });

  test('pane float keeps them too', () => {
    const { stdout, exitCode } = runCLI(['pane', 'float', 'printf', '[%s]', '-j', '--json'], {
      env: { TMUX_PANE: '%5', MOCK_TMUX_LIST_PANES: '4242' },
    });
    expect(exitCode).toBe(0);
    expect(stdout).toBe('[-j][--json]');
  });
});
