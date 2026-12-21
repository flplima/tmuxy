const fs = require('fs');
const path = require('path');
const { withScratchDir } = require('./helpers/env');
const { runCLI } = require('./helpers/run-cli');

const CLI_DIR = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy');
const BROWSER_SCRIPT = path.join(CLI_DIR, 'browser');

const hexOf = (text) => Buffer.from(text, 'utf8').toString('hex');

describe('$BROWSER (packages/tmuxy-cli/bin/tmuxy/browser)', () => {
  test('targets TMUX_PANE as separate -t and %id args and sends hex URL to latest control-mode client', () => {
    const url = 'https://github.com/login/device';
    const { exitCode, stderr, tmuxCalls } = runCLI([url], {
      cli: BROWSER_SCRIPT,
      env: {
        IFS: '|',
        TMUX_PANE: '%814',
        MOCK_TMUX_VERSION: '3.5a',
        MOCK_TMUX_SESSION: 'work',
        MOCK_TMUX_SESSION_GROUP: '',
        MOCK_TMUX_LIST_CLIENTS: [
          '0|9999|work||/dev/ttys000',
          '1|1000|work||/dev/ttys001',
          '1|2000|work||/dev/ttys002',
          '1|3000|other||/dev/ttys003',
        ].join('\n'),
      },
    });

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);

    const sessionQuery = tmuxCalls.find(
      (call) =>
        call.args[0] === 'display-message' &&
        call.args.includes('#{session_name}|#{session_group}'),
    );
    // `-t` and `%814` must be two separate argv elements, never `'-t %814'`
    // (bash 3.2 leaks prefix `IFS='|'` into `< <(...)`, which broke unquoted
    // `${TMUX_PANE:+-t "$TMUX_PANE"}`).
    expect(sessionQuery?.args).toEqual([
      'display-message',
      '-p',
      '-t',
      '%814',
      '#{session_name}|#{session_group}',
    ]);

    const sendCall = tmuxCalls.find((call) => call.args[0] === 'run-shell');
    expect(sendCall?.target).toBe('%814');
    expect(sendCall?.args[1]).toContain(
      `display-message -c '/dev/ttys002' -- '__TMUXY_OPEN_URL__:${hexOf(url)}'`,
    );
  });

  test('matches a control-mode client attached to another session in the same session group', () => {
    const url = 'https://example.com/group?a=1&b=2';
    const { exitCode, tmuxCalls } = runCLI([url], {
      cli: BROWSER_SCRIPT,
      env: {
        TMUX_PANE: '%42',
        MOCK_TMUX_SESSION: 'win-1',
        MOCK_TMUX_SESSION_GROUP: 'desk-group',
        MOCK_TMUX_LIST_CLIENTS: '1|1500|win-2|desk-group|/dev/ttys009',
      },
    });

    expect(exitCode).toBe(0);
    const sendCall = tmuxCalls.find((call) => call.args[0] === 'run-shell');
    expect(sendCall?.args[1]).toContain(
      `display-message -c '/dev/ttys009' -- '__TMUXY_OPEN_URL__:${hexOf(url)}'`,
    );
  });

  test('refuses non-openable URLs, tmux older than 3.4, and sessions without a control-mode client', () => {
    const badUrl = runCLI(['file:///etc/passwd'], { cli: BROWSER_SCRIPT });
    expect(badUrl.exitCode).toBe(2);
    expect(badUrl.stderr).toContain('only http(s) and mailto links');
    expect(badUrl.tmuxCalls).toHaveLength(0);

    const oldTmux = runCLI(['https://example.com'], {
      cli: BROWSER_SCRIPT,
      env: { TMUX_PANE: '%814', MOCK_TMUX_VERSION: '3.3a' },
    });
    expect(oldTmux.exitCode).toBe(1);
    expect(oldTmux.stderr).toContain('tmux 3.4 or later');

    const noClient = runCLI(['https://example.com'], {
      cli: BROWSER_SCRIPT,
      env: {
        TMUX_PANE: '%814',
        MOCK_TMUX_SESSION: 'work',
        MOCK_TMUX_LIST_CLIENTS: '0|1000|work||/dev/ttys001',
      },
    });
    expect(noClient.exitCode).toBe(1);
    expect(noClient.stderr).toContain("session 'work'");
  });

  test('CLI helpers pass -t and target as separate argv elements even when IFS has no space', () => {
    const targeted = withScratchDir('tmuxy-ifs-', (dir) => {
      const scriptPath = path.join(dir, 'check-ifs.sh');
      fs.writeFileSync(
        scriptPath,
        [
          '#!/usr/bin/env bash',
          'set -euo pipefail',
          `source "${CLI_DIR}/_lib"`,
          `source "${CLI_DIR}/_reap"`,
          `source "${CLI_DIR}/cli-close-guard.sh"`,
          `IFS='|'`,
          'TMUX_PANE=%814',
          '_run_shell true',
          '_guard_close %814 %814 false',
          '_record_pane_reap_pid %814',
          '_record_window_reap_pids @9',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );

      const { exitCode, stderr, tmuxCalls, rawRunShells } = runCLI([], {
        cli: scriptPath,
        env: { MOCK_TMUX_PANE_PID: '4242' },
      });
      expect(stderr).toBe('');
      expect(exitCode).toBe(0);
      return [
        ...rawRunShells.map((c) => c.args),
        ...tmuxCalls
          .filter((c) => c.args[0] === 'list-panes' || c.args[0] === 'display-message')
          .map((c) => c.args),
      ];
    });

    expect(targeted.length).toBeGreaterThanOrEqual(4);
    for (const args of targeted) {
      expect(args.some((arg) => arg.startsWith('-t '))).toBe(false);
      const tIdx = args.indexOf('-t');
      expect(tIdx).toBeGreaterThan(-1);
      expect(['%814', '@9']).toContain(args[tIdx + 1]);
    }
  });
});
