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
