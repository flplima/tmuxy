/**
 * `tmuxy cleanup` — reaping shells left hanging by a pane tmuxy closed while
 * its shell was still starting up.
 *
 * The reaper never scans unrelated processes by `ps` shape (name / zero CPU
 * time): it acts only on PIDs recorded in the per-socket ledger under
 * `$TMUXY_STATE_DIR/reap-pids/`, still alive under pid 1, and never itself or
 * an ancestor. See `helpers/run-reaper.js`.
 */

const { SOCKET, withScratchDir } = require('./helpers/env');
const { runCLI } = require('./helpers/run-cli');
const { readLedger, runReaper, spawnSleeper } = require('./helpers/run-reaper');
const { playedTmux } = require('./helpers/seal');

describe('tmuxy cleanup (reap-orphan-shells)', () => {
  test('selects recorded PIDs orphaned under pid 1 without touching unrecorded idle shells', () => {
    // Even idle shells under pid 1 with matching TMUX= in the environment are
    // ignored unless tmuxy recorded their PID for this socket.
    const ps = [
      '  501     1 /bin/zsh',
      '  502     1 -bash',
      '  503     1 /bin/bash', // unrecorded idle shell
      '  504     1 /bin/zsh', // unrecorded idle shell
    ].join('\n');
    const res = runReaper({
      ps,
      recorded: ['501\tzsh', '502'],
      env: { TMUX: playedTmux() },
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('Would reap 2 orphaned shell(s): 501 502');
    // Dry-run does not mutate the ledger.
    expect(res.ledger).toEqual(['501\tzsh', '502']);
  });

  test('never selects unrecorded idle shells when the ledger is empty', () => {
    const res = runReaper({
      ps: ['  501     1 /bin/bash', '  502     1 /bin/zsh'].join('\n'),
      env: { TMUX: playedTmux() },
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('No orphaned shells.');
  });

  test('spares PIDs recorded under another socket', () => {
    const res = runReaper({
      ps: '  501     1 /bin/zsh',
      recorded: { 'other-socket': ['501\tzsh'] },
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('No orphaned shells.');
  });

  test('spares recorded PIDs still owned by a live parent, already dead, or reused by another command', () => {
    const ps = [
      '  900     1 tmux',
      '  501   900 /bin/zsh', // live parent (ppid != 1)
      '  503     1 /usr/bin/tail', // PID reused by a different command
    ].join('\n');
    const res = runReaper({
      ps,
      recorded: ['501\tzsh', '502\tzsh', '503\tzsh'], // 502 is already dead
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('No orphaned shells.');
  });

  test('never selects itself or an ancestor even if recorded in the ledger', () => {
    const selfRes = runReaper({
      ps: '  SELF     1 /bin/bash',
      recordSelf: 'self',
    });
    expect(selfRes.exitCode).toBe(0);
    expect(selfRes.stdout).toBe('No orphaned shells.');

    const ancRes = runReaper({
      ps: ['  ANCESTOR     1 /bin/bash', '  SELF  ANCESTOR /bin/bash'].join('\n'),
      recordSelf: 'ancestor',
    });
    expect(ancRes.exitCode).toBe(0);
    expect(ancRes.stdout).toBe('No orphaned shells.');
  });

  test('reaps a recorded orphaned process with SIGKILL and prunes dead/reaped entries from the ledger', async () => {
    const sleeper = spawnSleeper();
    try {
      const { pid } = sleeper;
      const ps = [
        `  ${pid}     1 /usr/bin/sleep`,
        '  900     1 tmux',
        '  501   900 /bin/zsh', // still has a live parent: kept in ledger
        '  503     1 /usr/bin/tail', // comm mismatch: pruned
      ].join('\n');
      const res = runReaper({
        ps,
        recorded: [`${pid}\tsleep`, '501\tzsh', '502\tzsh', '503\tzsh'],
        args: ['--json'],
      });
      expect(res.exitCode).toBe(0);
      expect(JSON.parse(res.stdout)).toEqual({
        ok: true,
        dryRun: false,
        reaped: 1,
        pids: [pid],
      });
      expect(await sleeper.exited).toEqual({ code: null, signal: 'SIGKILL' });
      // Reaped, dead (502), and reused (503) entries are pruned; live non-pid-1 (501) stays.
      expect(res.ledger).toEqual(['501\tzsh']);
    } finally {
      sleeper.cleanup();
    }
  });

  test('honors --dry-run, --quiet, --json, and rejects bad flags with exit 2', () => {
    const ps = '  501     1 /bin/zsh';
    const dryJson = runReaper({ ps, recorded: ['501'], args: ['--dry-run', '--json'] });
    expect(dryJson.exitCode).toBe(0);
    expect(JSON.parse(dryJson.stdout)).toEqual({
      ok: true,
      dryRun: true,
      reaped: 0,
      pids: [501],
    });

    const quiet = runReaper({ ps, recorded: ['501'], args: ['--dry-run', '--quiet'] });
    expect(quiet.exitCode).toBe(0);
    expect(quiet.stdout).toBe('');

    const badText = runReaper({ args: ['--reap-everything'] });
    expect(badText.exitCode).toBe(2);
    expect(badText.stderr).toContain("unknown argument '--reap-everything'");

    const badJson = runReaper({ args: ['--reap-everything', '--json'] });
    expect(badJson.exitCode).toBe(2);
    expect(badJson.stderr).toBe('');
    expect(JSON.parse(badJson.stdout)).toEqual({
      ok: false,
      error: "unknown argument '--reap-everything'",
      code: 2,
    });
  });

  test('pane kill, tab kill, session kill, and pane float record closing pane PIDs in the socket ledger', () => {
    withScratchDir('tmuxy-reap-cli-', (stateDir) => {
      const base = { TMUXY_STATE_DIR: stateDir };

      expect(
        runCLI(['pane', 'kill', '%5'], { env: { ...base, MOCK_TMUX_PANE_PID: '4101' } }).exitCode,
      ).toBe(0);
      expect(
        runCLI(['tab', 'kill', '@2'], { env: { ...base, MOCK_TMUX_LIST_PANES: '4102\n4103' } })
          .exitCode,
      ).toBe(0);
      expect(
        runCLI(['session', 'kill', 'work'], {
          env: {
            ...base,
            MOCK_TMUX_LIST_SESSIONS: 'tmuxy\\nwork',
            MOCK_TMUX_LIST_PANES: '4104',
          },
        }).exitCode,
      ).toBe(0);
      expect(
        runCLI(['pane', 'float', 'true'], {
          env: {
            ...base,
            TMUX_PANE: '%5',
            MOCK_TMUX_WINDOW_ID: '@3',
            MOCK_TMUX_LIST_PANES: '4105',
          },
        }).exitCode,
      ).toBe(0);

      const recorded = readLedger(stateDir, SOCKET).map((line) => line.split('\t')[0]);
      expect(recorded).toEqual(['4101', '4102', '4103', '4104', '4105']);
    });
  });
});
