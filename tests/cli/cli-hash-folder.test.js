/**
 * A folder holding `#` reaches tmux as itself. tmux reads a start directory
 * (`-c`) as a format, so `a#Sb` would start the pane in `a<session>b`, and
 * `run-shell` reads its own command as a format once more before that.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { SOCKET } = require('./helpers/env');

const STACK = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy/stack');
const IN_PANE_1 = { TMUX_PANE: '%1' };

const runShells = (tmuxCalls) =>
  tmuxCalls.filter((call) => call.args[0] === 'run-shell').map((call) => call.args[1]);

describe('a folder holding # is the folder tmux starts in', () => {
  // Through run-shell, then `-c`: each `#` goes in four times to arrive once.
  test('session new --cwd', () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-hash-'));
    try {
      const folder = path.join(fs.realpathSync(parent), 'a#Sb');
      fs.mkdirSync(folder);
      const { exitCode, tmuxCalls } = runCLI(['session', 'new', 'h', '--cwd', folder]);
      expect(exitCode).toBe(0);
      expect(runShells(tmuxCalls)).toEqual([
        `tmux -L ${SOCKET} -u new-session -d -s 'h' -c '${folder.replace('#', '####')}'`,
      ]);
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  });

  test('pane run --cwd', () => {
    const { exitCode, tmuxCalls } = runCLI(['pane', 'run', '--cwd', '/tmp/a#Sb', '--', 'true'], {
      env: IN_PANE_1,
    });
    expect(exitCode).toBe(0);
    const [split] = runShells(tmuxCalls);
    expect(split).toContain(` -c '/tmp/a####Sb' `);
  });

  // `stack new` runs inside run-shell already: one doubling, for `-c`.
  test('stack new, in the folder of the pane it stacks on', () => {
    const { exitCode, tmuxCalls } = runCLI(['new', '%1'], {
      cli: STACK,
      env: { MOCK_TMUX_PANE_PATH: '/tmp/a#Sb;', MOCK_TMUX_WINDOW_ID: '@1' },
    });
    expect(exitCode).toBe(0);
    const split = tmuxCalls.find((call) => call.args[0] === 'split-window');
    expect(split.args).toEqual(['split-window', '-v', '-f', '-t', '%1', '-c', '/tmp/a##Sb\\;']);
  });

  test('pane split and pane run read the named anchor pane cwd literally', () => {
    const env = { ...IN_PANE_1, MOCK_TMUX_PANE_PATH: '/tmp/a#Sb;' };
    const split = runCLI(['pane', 'split', '-h'], { env });
    expect(split.exitCode).toBe(0);
    expect(runShells(split.tmuxCalls)).toEqual([
      `TMUX_PANE=%1 tmux -L ${SOCKET} -u splitw -h -t %1 -c '/tmp/a####Sb\\;' -P -F '##{pane_id}'`,
    ]);

    const run = runCLI(['pane', 'run', '--focus=false', '--', 'true'], { env });
    expect(run.exitCode).toBe(0);
    expect(runShells(run.tmuxCalls)[0]).toContain(" -c '/tmp/a####Sb\\;' ");
  });
});
