/**
 * The CLI's contract (`tmuxy --help`, "Exit codes") past what
 * cli-contract.test.js holds. Where tmux itself says no: a target tmux
 * cannot find is exit 3, any other refusal exit 1, each with tmux's own
 * words, and under `--json` one failure object on stdout. Names read as
 * written, and the status `pane wait` answers for every way a program ends.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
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

// A `pane run --keep-open` pane stays alive after its program, waiting for
// Enter: its status is the one the run's wrapper wrote beside itself.
describe('pane wait on a pane run --keep-open made', () => {
  test('answers the program’s status while the pane waits for Enter', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-run.'));
    try {
      fs.writeFileSync(path.join(dir, 'status'), '7\n');
      const { exitCode, stdout } = runCLI(['pane', 'wait', '%4', '--for', '2s', '--json'], {
        env: { MOCK_TMUX_PANE_DEAD: '0', MOCK_TMUX_PANE_START_COMMAND: `'bash ${dir}/run.sh'` },
      });
      expect(exitCode).toBe(7);
      expect(JSON.parse(stdout)).toEqual({ ok: false, paneId: '%4', status: 7 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// A fast command's pane is gone by the time a second command names it: the
// label rides in the split's own command list.
describe('pane run --label', () => {
  const GONE_AFTER = {
    MOCK_TMUX_RUN_STATUS: '0',
    MOCK_TMUX_REFUSE: "can't find pane: %99",
    MOCK_TMUX_REFUSE_IF: '-t %99',
  };
  const runShells = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);

  test('labels a pane whose command has already exited', () => {
    const { exitCode, stdout, tmuxCalls } = runCLI(
      ['pane', 'run', '--wait', '--label', 'quick', '--json', '--', 'true'],
      { env: GONE_AFTER },
    );
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ ok: true, paneId: '%99', status: 0 });
    const ran = runShells(tmuxCalls);
    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatch(/^tmux .* splitw .* \\; set-option -p @tmuxy-label 'quick'$/);
  });

  test('--focus=false gives the focus back in the same list', () => {
    const { exitCode, tmuxCalls } = runCLI(
      ['pane', 'run', '--wait', '--focus=false', '--label', 'quick', '--', 'true'],
      { env: GONE_AFTER },
    );
    expect(exitCode).toBe(0);
    const [ran] = runShells(tmuxCalls);
    expect(ran).not.toContain(' -d ');
    expect(ran).toMatch(/set-option -p @tmuxy-label 'quick' \\; selectp -l$/);
  });
});
