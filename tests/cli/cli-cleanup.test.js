/**
 * `tmuxy cleanup` — reaping shells left hanging by a pane that died while its
 * shell was still starting up.
 *
 * The risk in this command is entirely in *which* processes it selects: it
 * sends SIGKILL, so a shell someone is using must never match, and neither
 * must an idle shell nobody's tmux started. These tests drive the real script
 * with a fake `ps` ahead of it on PATH, in --dry-run, so the selection is
 * asserted without a signal being sent to anything. See
 * `helpers/run-reaper.js`.
 */

const { runReaper, tmuxOf } = require('./helpers/run-reaper');

// A server pid that is in no fixture's table: the server has exited.
const GONE = 7001;

describe('tmuxy cleanup (reap-orphan-shells)', () => {
  test('selects a shell a gone server on this socket left under pid 1 with no CPU time', () => {
    // The shape of a real orphan: blocked inside start-up, so it has never
    // accumulated a tick of CPU time, and tmux is gone so pid 1 adopted it.
    expect(runReaper('  501     1   0:00.00 /bin/zsh', undefined, { 501: tmuxOf(GONE) })).toContain(
      'Would reap 1 orphaned shell(s): 501',
    );
  });

  test('spares an idle shell under pid 1 that no tmux started', () => {
    // A nohup-ed script waiting on its child, a container's entrypoint, a
    // macOS orphan: idle and adopted by pid 1, but nothing in its environment
    // says a tmux server made it.
    expect(runReaper('  501     1  00:00:00 /bin/bash')).toBe('No orphaned shells.');
  });

  test('spares a shell another socket started', () => {
    const output = runReaper('  501     1   0:00.00 /bin/zsh', undefined, {
      501: tmuxOf(GONE, 'someone-elses'),
    });
    expect(output).toBe('No orphaned shells.');
  });

  test('spares a shell whose server still runs', () => {
    // Its parent exited, its server did not: something the user runs, not a
    // pane tmux tore down.
    const output = runReaper(
      ['  900     1   0:03.00 tmux', '  501     1   0:00.00 /bin/zsh'].join('\n'),
      undefined,
      { 501: tmuxOf(900) },
    );
    expect(output).toBe('No orphaned shells.');
  });

  test('never selects itself', () => {
    // The reaper is a bash under pid 1 itself in a container, and inherits
    // the TMUX of the pane it was started from.
    const output = runReaper('  SELF     1  00:00:00 bash', undefined, { any: tmuxOf(GONE) });
    expect(output).toBe('No orphaned shells.');
  });

  test('spares a shell that has run something, even under pid 1', () => {
    expect(runReaper('  501     1   0:02.31 /bin/zsh', undefined, { 501: tmuxOf(GONE) })).toBe(
      'No orphaned shells.',
    );
  });

  test("spares a live pane's shell, which has the tmux server as its parent", () => {
    expect(runReaper('  501   900   0:00.00 /bin/zsh', undefined, { 501: tmuxOf(GONE) })).toBe(
      'No orphaned shells.',
    );
  });

  test('spares a non-shell process parked under pid 1 with no CPU time', () => {
    expect(runReaper('  501     1   0:00.00 /usr/bin/tail', undefined, { 501: tmuxOf(GONE) })).toBe(
      'No orphaned shells.',
    );
  });

  test("recognises a login shell by its leading dash and Linux's HH:MM:SS zero", () => {
    // macOS writes `0:00.00`, Linux `00:00:00`. Both mean the same thing, and
    // CI runs the Linux form.
    const output = runReaper(
      ['  501     1   0:00.00 -zsh', '  502     1  00:00:00 /bin/bash'].join('\n'),
      undefined,
      { 501: tmuxOf(GONE), 502: tmuxOf(GONE) },
    );
    expect(output).toContain('Would reap 2 orphaned shell(s): 501 502');
  });

  test('selects every orphan in one pass and leaves the rest alone', () => {
    const output = runReaper(
      [
        '  101     1   0:00.00 /bin/zsh', // orphan
        '  102   900   0:00.00 /bin/zsh', // live pane
        '  103     1   0:00.00 /bin/bash', // orphan
        '  104     1   1:12.00 /bin/zsh', // ran something
        '  105     1   0:00.00 /usr/bin/tail', // not a shell
        '  106     1   0:00.00 /bin/sh', // no tmux started it
      ].join('\n'),
      undefined,
      { 101: tmuxOf(GONE), 102: tmuxOf(GONE), 103: tmuxOf(GONE), 104: tmuxOf(GONE) },
    );
    expect(output).toContain('Would reap 2 orphaned shell(s): 101 103');
  });

  test('says nothing at all when quiet', () => {
    expect(
      runReaper('  501     1   0:00.00 /bin/zsh', ['--dry-run', '--quiet'], { 501: tmuxOf(GONE) }),
    ).toBe('');
  });

  test('rejects an unknown argument rather than guessing', () => {
    expect(() => runReaper('', ['--reap-everything'])).toThrow();
  });
});
