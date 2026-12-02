const { runCLI } = require('./helpers/run-cli');

/**
 * `tmuxy preset` is the server binary's `preset` verb
 * (`packages/tmuxy-verbs/src/preset_cli.rs`; what it writes, against a linked
 * plugin, in `packages/tmuxy-server/tests/preset_verbs.rs`): the script
 * forwards what it was given, `--json` included, and sends tmux nothing.
 */
describe('CLI preset', () => {
  test.each([
    [['preset', 'list'], 'preset list'],
    [['preset', 'list', '--json'], 'preset list --json'],
    [['preset', 'apply', 'look:calm', '--dry-run'], 'preset apply look:calm --dry-run'],
    [['--json', 'preset', 'apply', 'look:calm'], 'preset apply look:calm --json'],
    [['preset', 'export', 'mine', '--dir', '/tmp/x'], 'preset export mine --dir /tmp/x'],
  ])('%j is the preset verb %p', (args, verb) => {
    const { stdout, exitCode, tmuxCalls } = runCLI(args);
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(`mock-server-started ${verb}`);
    expect(tmuxCalls).toEqual([]);
  });

  test('the top-level help lists it', () => {
    const { stdout } = runCLI(['--help']);
    expect(stdout).toMatch(/^ {2}preset {6}The looks plugins ship/m);
  });
});
