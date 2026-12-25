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
const { MOCKS_DIR, scriptEnv, withScratchDir } = require('./helpers/env');
const { startTree } = require('./helpers/process-tree');
const { waitFor } = require('./helpers/wait');

const CLI_PATH = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy-cli');

describe('a target tmux cannot find', () => {
  test.each([
    [['pane', 'kill', '%999'], "can't find pane: %999"],
    [['pane', 'select', '%999'], "can't find pane: %999"],
    [['pane', 'swap', '%0', '%999'], "can't find pane: %999"],
    [['pane', 'capture', '%999'], "can't find pane: %999"],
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

    const run = runCLI(['pane', 'run', '--focus=false', '--json', '--', 'cat'], { env });
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toBe('');
    expect(JSON.parse(run.stdout)).toEqual({
      ok: false,
      error: 'no space for new pane',
      code: 1,
    });
  });

  test('pane run --json with no server and cleanup --json answer in JSON', () => {
    const noServer = runCLI(['pane', 'run', '--json', '--', 'true'], {
      env: { MOCK_TMUX_NO_SERVER: '1' },
    });
    expect(noServer.exitCode).toBe(4);
    expect(noServer.stderr).toBe('');
    expect(JSON.parse(noServer.stdout)).toMatchObject({ ok: false, code: 4 });

    const cleanup = runCLI(['cleanup', '--json']);
    expect(cleanup.exitCode).toBe(0);
    expect(JSON.parse(cleanup.stdout)).toMatchObject({ ok: true, reaped: 0, pids: [] });

    const badCleanup = runCLI(['cleanup', '--bogus', '--json']);
    expect(badCleanup.exitCode).toBe(2);
    expect(badCleanup.stderr).toBe('');
    expect(JSON.parse(badCleanup.stdout)).toMatchObject({ ok: false, code: 2 });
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
    expect(JSON.parse(stdout)).toEqual({
      ok: false,
      error: 'command in %4 exited with status 137',
      code: 137,
      paneId: '%4',
      status: 137,
    });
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
      expect(JSON.parse(stdout)).toEqual({
        ok: false,
        error: 'command in %4 exited with status 7',
        code: 7,
        paneId: '%4',
        status: 7,
      });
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

// `pane run` leaves no tmuxy-run.* directory behind on timeout, split refusal,
// Ctrl-C, --keep-open close or killed pane, and publishes its status file
// atomically so `--wait` never reads an empty file mid-write.
describe('pane run cleanup and atomic status', () => {
  const runDirs = (dir) => fs.readdirSync(dir).filter((name) => name.startsWith('tmuxy-run.'));
  const wrapperFrom = (tmuxCalls) => {
    const split = tmuxCalls.find((c) => c.args[0] === 'run-shell').args[1];
    return /'bash ([^']*\/tmuxy-run\.[^/]+\/run\.sh)'/.exec(split)[1];
  };

  test('--wait removes its temp dir on --for timeout, split refusal and SIGINT', async () => {
    await withScratchDir('tmuxy-run-clean-', async (tmp) => {
      const timedOut = runCLI(['pane', 'run', '--wait', '--for', '1s', '--', 'cat'], {
        env: { TMUX_PANE: '%1', TMPDIR: tmp },
      });
      expect(timedOut.exitCode).toBe(1);
      expect(runDirs(tmp)).toEqual([]);

      const refused = runCLI(['pane', 'run', '--', 'true'], {
        env: { TMUX_PANE: '%1', TMPDIR: tmp, MOCK_TMUX_REFUSE: 'no space for new pane' },
      });
      expect(refused.exitCode).not.toBe(0);
      expect(runDirs(tmp)).toEqual([]);

      // SIGINT while waiting exits 130, emits failure JSON under --json, and cleans up via the EXIT trap.
      const tree = startTree(
        CLI_PATH,
        ['pane', 'run', '--wait', '--json', '--', 'cat'],
        scriptEnv(tmp, { TMUX_PANE: '%1', TMPDIR: tmp }),
      );
      try {
        let code = null;
        let out = '';
        tree.child.stdout.on('data', (chunk) => {
          out += chunk.toString();
        });
        tree.child.on('exit', (c) => {
          code = c;
        });
        await waitFor('tmuxy-run dir to appear', () => runDirs(tmp).length > 0, {
          over: () => code !== null,
        });
        tree.child.kill('SIGINT');
        await waitFor('pane run to exit after SIGINT', () => code !== null);
        expect(code).toBe(130);
        expect(JSON.parse(out)).toEqual({ ok: false, error: 'interrupted', code: 130 });
        expect(runDirs(tmp)).toEqual([]);
      } finally {
        await tree.stop();
      }
    });
  });

  // Whichever tool makes the directory interrupts the CLI as soon as it is there.
  test('leaves no temp dir when interrupted the moment it is made', async () => {
    await withScratchDir('tmuxy-run-int-', async (tmp) => {
      const bin = path.join(tmp, 'bin');
      const interrupted = path.join(tmp, 'interrupted');
      fs.mkdirSync(bin);
      for (const tool of ['mktemp', 'mkdir']) {
        const stub = [
          '#!/bin/bash',
          `command -p ${tool} "$@" || exit`,
          `for dir in "${tmp}"/tmuxy-run.*; do`,
          `  [ ! -d "$dir" ] || { touch "${interrupted}"; kill -INT "$PPID"; }`,
          'done',
        ];
        fs.writeFileSync(path.join(bin, tool), stub.join('\n'), { mode: 0o755 });
      }
      const { exitCode, stdout } = runCLI(['pane', 'run', '--wait', '--json', '--', 'cat'], {
        env: { TMUX_PANE: '%1', TMPDIR: tmp, PATH: `${bin}:${MOCKS_DIR}:${process.env.PATH}` },
      });
      expect(fs.existsSync(interrupted)).toBe(true);
      expect(exitCode).toBe(130);
      expect(JSON.parse(stdout)).toEqual({ ok: false, error: 'interrupted', code: 130 });
      expect(runDirs(tmp)).toEqual([]);
    });
  });

  test('wrapper writes status atomically and cleans up on exit, --keep-open close and SIGHUP', async () => {
    await withScratchDir('tmuxy-run-wrap-', async (tmp) => {
      // Non-waiting wrapper: atomic write + cleans up when the pane's process
      // group receives SIGHUP (as `tmux kill-pane` sends).
      const ready = path.join(tmp, 'ready');
      const run = runCLI(['pane', 'run', '--', 'sh', '-c', `touch "${ready}"; exec cat`], {
        env: { TMUX_PANE: '%1', TMPDIR: tmp },
      });
      expect(run.exitCode).toBe(0);
      const wrapper = wrapperFrom(run.tmuxCalls);
      const script = fs.readFileSync(wrapper, 'utf8');
      expect(script).toContain('status.tmp');
      expect(script).toContain('mv -f');

      const tree = startTree('bash', [wrapper], scriptEnv(tmp), { stdin: 'pipe' });
      try {
        let exited = false;
        tree.child.on('exit', () => {
          exited = true;
        });
        await waitFor('command to start', () => fs.existsSync(ready), { over: () => exited });
        process.kill(-tree.child.pid, 'SIGHUP');
        await waitFor('wrapper to exit after SIGHUP', () => exited);
        expect(runDirs(tmp)).toEqual([]);
      } finally {
        await tree.stop();
      }

      // --wait --keep-open: status exists while waiting for Enter; dir is
      // removed once Enter closes the pane.
      const keep = runCLI(['pane', 'run', '--wait', '--keep-open', '--', 'sh', '-c', 'exit 7'], {
        env: { TMUX_PANE: '%1', TMPDIR: tmp, MOCK_TMUX_RUN_STATUS: '7' },
      });
      expect(keep.exitCode).toBe(7);
      const keepWrapper = wrapperFrom(keep.tmuxCalls);
      const keepDir = path.dirname(keepWrapper);
      fs.rmSync(path.join(keepDir, 'status'));

      const keepTree = startTree('bash', [keepWrapper], scriptEnv(tmp), { stdin: 'pipe' });
      try {
        let keepCode = null;
        keepTree.child.on('exit', (c) => {
          keepCode = c;
        });
        await waitFor(
          'keep-open wrapper to publish status',
          () => fs.existsSync(path.join(keepDir, 'status')),
          { over: () => keepCode !== null },
        );
        expect(fs.readFileSync(path.join(keepDir, 'status'), 'utf8').trim()).toBe('7');
        keepTree.child.stdin.end('\n');
        await waitFor('keep-open wrapper to exit after Enter', () => keepCode !== null);
        expect(keepCode).toBe(7);
        expect(runDirs(tmp)).toEqual([]);
      } finally {
        await keepTree.stop();
      }
    });
  });
});
