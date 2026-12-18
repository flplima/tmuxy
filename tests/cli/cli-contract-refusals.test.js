/**
 * The CLI's contract (`tmuxy --help`, "Exit codes") where tmux itself says
 * no: a target tmux cannot find is exit 3, any other refusal exit 1, each
 * with tmux's own words, and under `--json` one failure object on stdout.
 */

const { runCLI } = require('./helpers/run-cli');

describe('a target tmux cannot find', () => {
  test.each([
    [['pane', 'kill', '%999'], "can't find pane: %999"],
    [['pane', 'select', '%999'], "can't find pane: %999"],
    [['pane', 'swap', '%0', '%999'], "can't find pane: %999"],
    [['pane', 'capture', '%999'], "can't find pane: %999"],
    [['pane', 'state', 'idle', '%999'], "can't find pane: %999"],
    [['tab', 'select', '@99'], "can't find window: @99"],
    [['tab', 'select', '0'], "can't find window: 0"],
    [['tab', 'kill', '@99'], "can't find window: @99"],
  ])('%j is exit 3, in tmux’s words', (args, refusal) => {
    const env = { MOCK_TMUX_REFUSE: refusal };
    const json = runCLI([...args, '--json'], { env });
    expect(json.exitCode).toBe(3);
    expect(json.stderr).toBe('');
    expect(JSON.parse(json.stdout)).toEqual({ ok: false, error: refusal, code: 3 });

    const text = runCLI(args, { env });
    expect(text.exitCode).toBe(3);
    expect(text.stdout).toBe('');
    expect(text.stderr).toBe(`Error: ${refusal}\n`);
  });

  test('any other refusal is exit 1, in JSON too', () => {
    const env = { MOCK_TMUX_REFUSE: 'no space for new pane' };
    const json = runCLI(['pane', 'split', '--json'], { env });
    expect(json.exitCode).toBe(1);
    expect(JSON.parse(json.stdout)).toEqual({
      ok: false,
      error: 'no space for new pane',
      code: 1,
    });
  });
});

// awk's `-v` reads escapes in a value: `a\b` was looked for as `a`, a
// backspace and `b`, and never found.
describe('a name holding a backslash', () => {
  test('names its pane', () => {
    const { exitCode, stdout } = runCLI(['pane', 'kill', 'a\\b', '--json'], {
      env: { MOCK_TMUX_LABELS: '%4\\ta\\\\b\\tnpm\\tmain:1' },
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ ok: true, paneId: '%4' });
  });

  test('names its tab', () => {
    const { exitCode, stdout } = runCLI(['tab', 'select', 'a\\b', '--json'], {
      env: { MOCK_TMUX_TAB_NAMES: '@3\\ta\\\\b\\tmain' },
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ ok: true, tabId: '@3' });
  });
});

// tmux leaves `pane_dead_status` empty for a program a signal ended, and
// says which signal: read as 0, a crash or a `kill -9` was a success.
describe('pane wait on a program a signal ended', () => {
  test('exits 128 plus the signal, as a shell reports it', () => {
    const { exitCode, stdout } = runCLI(['pane', 'wait', '%4', '--json'], {
      env: {
        MOCK_TMUX_PANE_DEAD: '1',
        MOCK_TMUX_PANE_DEAD_STATUS: '',
        MOCK_TMUX_PANE_DEAD_SIGNAL: '9',
      },
    });
    expect(exitCode).toBe(137);
    expect(JSON.parse(stdout)).toEqual({ ok: false, paneId: '%4', status: 137 });
  });

  test('a dead pane that says neither is a failure, never 0', () => {
    const { exitCode } = runCLI(['pane', 'wait', '%4'], {
      env: { MOCK_TMUX_PANE_DEAD: '1', MOCK_TMUX_PANE_DEAD_STATUS: '' },
    });
    expect(exitCode).toBe(1);
  });
});
