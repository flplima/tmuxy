const path = require('path');
const { runCLI } = require('./helpers/run-cli');

const NAV_SCRIPT = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy/nav');

// `nav`, `nav --help` and `nav -h` printing the usage are cli-help.test.js.
describe('CLI nav subcommand', () => {
  test('help lists all directions', () => {
    const { stdout } = runCLI(['nav', '--help']);
    for (const direction of ['left', 'right', 'up', 'down', 'next', 'prev']) {
      expect(stdout).toContain(direction);
    }
  });

  // `#{pane_id}`: the script acts on the pane the key was pressed in.
  test.each(['left', 'right', 'up', 'down', 'next', 'prev'])(
    '%s dispatches run-shell with nav %s for the calling pane',
    (direction) => {
      const { exitCode, tmuxCalls } = runCLI(['nav', direction]);
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args[0]).toBe('run-shell');
      expect(tmuxCalls[0].args[1]).toMatch(new RegExp(`/nav' ${direction}\\b`));
      expect(tmuxCalls[0].args[1]).toContain('#{pane_id}');
    },
  );

  test('an unknown direction is refused, with the usage, and reaches tmux not at all', () => {
    const { stderr, exitCode, tmuxCalls } = runCLI(['nav', 'diagonal']);
    expect(exitCode).toBe(2);
    expect(stderr).toContain('Unknown direction: diagonal');
    expect(stderr).toContain('Usage: tmuxy nav <direction>');
    expect(tmuxCalls).toHaveLength(0);
  });

  // Pressing left at the left sidebar's outer edge (or right at the right
  // sidebar's) is a no-op and must exit 0 so tmux does not surface a
  // `run-shell exited with status 1` error notice.
  test.each([
    ['sidebar-left', 'left', false],
    ['sidebar-left', 'right', true],
    ['sidebar-right', 'right', false],
    ['sidebar-right', 'left', true],
  ])('in %s, nav %s exits 0 (focuses panes: %s)', (windowType, direction, focusesPanes) => {
    const { exitCode, tmuxCalls } = runCLI([direction, '%5'], {
      cli: NAV_SCRIPT,
      env: { MOCK_TMUX_WINDOW_TYPE: windowType },
    });
    expect(exitCode).toBe(0);
    const focusSet = tmuxCalls.find(
      (c) => c.args[0] === 'set-option' && c.args.includes('@tmuxy-focus-request'),
    );
    if (focusesPanes) {
      expect(focusSet?.args).toContain('panes');
    } else {
      expect(focusSet).toBeUndefined();
    }
  });
});
