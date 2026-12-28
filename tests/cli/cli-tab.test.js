const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { runGuarded } = require('./helpers/plugin-guards');
const { SOCKET } = require('./helpers/env');
const {
  LIST_WINDOWS_OUTPUT,
  LIST_WINDOWS_JSON,
  LIST_WINDOWS_WITH_HIDDEN_OUTPUT,
  LIST_WINDOWS_HOSTILE_OUTPUT,
} = require('./helpers/fixtures');

const SCRIPTS_DIR = path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy');

describe('CLI tab subcommands', () => {
  describe('tab list', () => {
    test('lists tabs (plain)', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'list']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args[0]).toBe('list-windows');
    });

    test('lists tabs --json', () => {
      const { stdout, exitCode } = runCLI(['tab', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_WINDOWS: LIST_WINDOWS_OUTPUT },
      });
      expect(exitCode).toBe(0);
      const parsed = JSON.parse(stdout);
      expect(parsed).toEqual(LIST_WINDOWS_JSON);
    });

    test('--json is the same under a locale that is not UTF-8', () => {
      // cron, a systemd unit, `docker exec`: a tmux client that is not UTF-8
      // prints every tab of a -F answer as `_`, and tabs split the fields.
      const { stdout, exitCode } = runCLI(['tab', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_WINDOWS: LIST_WINDOWS_OUTPUT, LC_ALL: 'C', LANG: 'C' },
      });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual(LIST_WINDOWS_JSON);
    });

    test('--json excludes chrome windows (float/sidebar/hidden)', () => {
      const { stdout, exitCode } = runCLI(['tab', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_WINDOWS: LIST_WINDOWS_WITH_HIDDEN_OUTPUT },
      });
      expect(exitCode).toBe(0);
      const parsed = JSON.parse(stdout);
      expect(parsed).toEqual(LIST_WINDOWS_JSON);
    });

    test('--json survives a window name containing a comma and a quote', () => {
      // Window names are user-controlled (`tmuxy tab rename`). The old
      // comma-joined, unescaped serializer shifted every field after the name
      // and emitted unparseable JSON for a name like: build, "test"
      const { stdout, exitCode } = runCLI(['tab', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_WINDOWS: LIST_WINDOWS_HOSTILE_OUTPUT },
      });
      expect(exitCode).toBe(0);
      const parsed = JSON.parse(stdout);
      expect(parsed).toEqual([
        { id: '@0', index: 0, name: 'build, "test"', panes: 2, active: true },
      ]);
    });

    // A name can hold any byte (`tmux rename-window $'\e[31mred'`): JSON
    // forbids a raw control character, so it is escaped, as a verb's answer
    // escapes it — the name comes back whole.
    test('--json keeps a window name holding a control character, escaped', () => {
      const { stdout, exitCode } = runCLI(['tab', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_WINDOWS: '@0\t0\t\x1b[31mred\t1\t1\ttab' },
      });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual([
        { id: '@0', index: 0, name: '\x1b[31mred', panes: 1, active: true },
      ]);
    });
  });

  // The tab itself is the server binary's `new-tab` verb
  // (packages/tmuxy-verbs/src/run_cli.rs; the command list is tmuxy-core's
  // `tmux_command::NewTab`).
  describe('tab create', () => {
    test.each([
      [['tab', 'create'], 'new-tab --'],
      [['tab', 'create', 'my-tab'], 'new-tab -- my-tab'],
      [['tab', 'create', 'my-tab', '--json'], 'new-tab --json -- my-tab'],
      // After `--` the word is the name, a leading dash and all.
      [['tab', 'create', '--', '-1'], 'new-tab -- -1'],
      [['tab', 'create', '--json', '--', '--help'], 'new-tab --json -- --help'],
    ])('%j hands the name to the new-tab verb', (args, verb) => {
      const { stdout, exitCode, tmuxCalls } = runCLI(args);
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(0);
      expect(stdout.trim()).toBe(`mock-server-started ${verb}`);
    });

    test('a name that looks like a flag is a bad command line', () => {
      const { exitCode } = runCLI(['tab', 'create', '-x']);
      expect(exitCode).toBe(2);
    });
  });

  // A kill sweeps the stash in the same command list: the killed tab's
  // parked group members get no `pane-died`, and a `tab kill` of the
  // caller's own tab ends the CLI with it, so a second command never runs.
  describe('tab kill', () => {
    const GC = `run-shell 'bash ${SCRIPTS_DIR}/pane-group gc'`;

    test('kills current tab', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'kill']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls.filter((call) => call.args[0] === 'run-shell').map((c) => c.args)).toEqual([
        ['run-shell', `tmux -L ${SOCKET} -u killw \\; ${GC}`],
      ]);
    });

    test('--json with no target answers the resolved @id', () => {
      const { exitCode, stdout } = runCLI(['tab', 'kill', '--json'], {
        env: { TMUX_PANE: '%1', MOCK_TMUX_WINDOW_ID: '@3' },
      });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ ok: true, tabId: '@3' });
    });

    test('kills specific tab', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'kill', '@2']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls.filter((call) => call.args[0] === 'run-shell').map((c) => c.args)).toEqual([
        ['run-shell', `tmux -L ${SOCKET} -u killw -t '@2' \\; ${GC}`],
      ]);
    });

    /** A tab is refused while any of its panes, other than the caller's own, says it is busy. */
    test('refuses a tab with a busy pane, naming it; --force closes it', () => {
      const env = {
        TMUX_PANE: '%1',
        MOCK_TMUX_GUARD_PANES: '%1|1|working||claude\n%2|0|idle||zsh\n%3|0|needs-input||codex',
      };
      const refused = runCLI(['tab', 'kill', '@2'], { env });
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain('would end a busy pane: %3 (codex, needs-input).');
      expect(refused.tmuxCalls.filter((call) => call.args[0] === 'run-shell')).toEqual([]);

      const forced = runCLI(['tab', 'kill', '@2', '--force'], { env });
      expect(forced.exitCode).toBe(0);
      expect(forced.tmuxCalls.filter((call) => call.args[0] === 'run-shell')).toHaveLength(1);
    });
  });

  describe('tab kill plugin guards', () => {
    /** A plugin's `tab.close` guard is asked about the tab, through a pane in it. */
    test('refuses a tab a plugin objects to; --force closes it without asking', () => {
      const env = {
        MOCK_TMUX_GUARD_PANES: '%2|1|idle||zsh\n%3|0|idle||vim',
        MOCK_PLUGIN_OBJECTIONS: '2 unpushed commits [git-guard:unpushed]',
      };
      const refused = runGuarded(['tab', 'kill', '@2'], { env });
      expect(refused.exitCode).toBe(1);
      expect(refused.guards).toEqual(['plugin guard tab.close %2']);
      expect(refused.stderr).toContain(
        'a plugin objects: 2 unpushed commits [git-guard:unpushed].',
      );
      expect(refused.tmuxCalls.filter((call) => call.args[0] === 'run-shell')).toEqual([]);

      const forced = runGuarded(['tab', 'kill', '@2', '--force'], { env });
      expect(forced.exitCode).toBe(0);
      expect(forced.guards).toEqual([]);
      expect(forced.tmuxCalls.filter((call) => call.args[0] === 'run-shell')).toHaveLength(1);
    });
  });

  describe('tab select', () => {
    test('selects tab by index', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'select', '2']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u select-window -t '2'`]);
    });

    test('select by index with --json answers the resolved @id', () => {
      const { exitCode, stdout } = runCLI(['tab', 'select', '2', '--json'], {
        env: { MOCK_TMUX_WINDOW_ID: '@5' },
      });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ ok: true, tabId: '@5' });
    });

    test('rejects extra arguments', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'select', '2', 'extra']);
      expect(exitCode).toBe(2);
      expect(tmuxCalls).toHaveLength(0);
    });

    test('selects tab by @id', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'select', '@1']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u select-window -t '@1'`,
      ]);
    });

    test('errors with no argument', () => {
      const { stderr, exitCode } = runCLI(['tab', 'select']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('tab index, @id or name required');
    });
  });

  describe('tab next', () => {
    test('goes to next tab', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'next']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u next-window`]);
    });
  });

  describe('tab prev', () => {
    test('goes to previous tab', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'prev']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u previous-window`]);
    });
  });

  describe('tab rename', () => {
    test('renames current tab', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'rename', 'new-name']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u rename-window -- 'new-name'`,
      ]);
    });

    test('errors with no name', () => {
      const { stderr, exitCode } = runCLI(['tab', 'rename']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('name required');
    });

    test('keeps a multi-word name in one argument', () => {
      // Previously run_safe flattened its args with $*, so the name reached
      // tmux as two bare words: the tab was renamed to "my" and the rest
      // became a stray argument.
      const { exitCode, tmuxCalls } = runCLI(['tab', 'rename', 'my tab']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u rename-window -- 'my tab'`,
      ]);
    });

    test.each([
      [['-1'], '-1'],
      [['--', '--x'], '--x'],
    ])('a name that starts with a dash is the name, after `--`: %j', (words, name) => {
      // tmux reads options until `--`: a bare `-1` was "unknown flag -1".
      const { exitCode, tmuxCalls } = runCLI(['tab', 'rename', ...words]);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u rename-window -- '${name}'`,
      ]);
    });

    test('escapes quotes, format-escapes # twice, and escapes a trailing semicolon', () => {
      // rename-window format-expands the name after run-shell already expanded
      // it, so each # goes in four times to land once. A trailing ; in a tmux
      // argv word splits the command list unless written \;.
      const { exitCode, tmuxCalls } = runCLI(['tab', 'rename', "it's #1 #S"]);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u rename-window -- 'it'\\''s ####1 ####S'`,
      ]);

      const semi = runCLI(['tab', 'rename', 'semi;']);
      expect(semi.exitCode).toBe(0);
      expect(semi.tmuxCalls[0].args).toEqual([
        'run-shell',
        String.raw`tmux -L ${SOCKET} -u rename-window -- 'semi\;'`,
      ]);
    });
  });

  describe('tab layout', () => {
    test('defaults to next layout', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'layout']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u next-layout`]);
    });

    test('selects specific layout', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'layout', 'even-h']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u select-layout -- 'even-h'`,
      ]);
    });

    test('uses next layout explicitly', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'layout', 'next']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u next-layout`]);
    });

    test("asks for a plugin's layout by name, and off lets the tab go", () => {
      const asked = runCLI(['tab', 'layout', 'my-plugin.main-column']);
      expect(asked.exitCode).toBe(0);
      expect(asked.tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u set-option -w @tmuxy-layout 'my-plugin.main-column'`,
      ]);
      const off = runCLI(['tab', 'layout', 'off']);
      expect(off.exitCode).toBe(0);
      expect(off.tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u set-option -u -w @tmuxy-layout`,
      ]);
      for (const name of ['spiral', 'a.b.c', '.b', 'a.', 'a.b c', "a.b';x"]) {
        const refused = runCLI(['tab', 'layout', name]);
        expect(refused.exitCode).toBe(2);
        expect(refused.tmuxCalls).toEqual([]);
      }
    });

    test('-t names the tab, by a pane in it too', () => {
      const { exitCode, tmuxCalls } = runCLI(['tab', 'layout', '-t', '%4', 'a.b']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls.at(-1).args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u set-option -w -t '%4' @tmuxy-layout 'a.b'`,
      ]);
    });
  });

  describe('tab state', () => {
    const rest = (key) => `##{s/(^| )${key}=[^ ]*//:@tmuxy-tab-state}`;

    test("a write replaces the key's own word, in one tmux command", () => {
      const set = runCLI(['tab', 'state', '-t', '@2', 'rows.on', '80%']);
      expect(set.exitCode).toBe(0);
      expect(set.tmuxCalls.at(-1).args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u set-option -wF -t '@2' @tmuxy-tab-state '${rest('rows[.]on')} rows.on=80%'`,
      ]);
      const unset = runCLI(['tab', 'state', 'rows.on', '--unset']);
      expect(unset.exitCode).toBe(0);
      expect(unset.tmuxCalls.at(-1).args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u set-option -wF @tmuxy-tab-state '${rest('rows[.]on')}'`,
      ]);
    });

    test('a key or a value that is not one word of the option is refused', () => {
      for (const args of [
        ['on', '1'],
        ['a.b.c', '1'],
        ['A.b', '1'],
        ['a.b', ''],
        ['a.b', 'x y'],
        ['a.b', '#{pid}'],
        ['a.b', "';x"],
        ['a.b', 'x'.repeat(65)],
        ['a.b', '1', '2'],
      ]) {
        const refused = runCLI(['tab', 'state', ...args]);
        expect(refused.exitCode).toBe(2);
        expect(refused.tmuxCalls).toEqual([]);
      }
    });
  });

  describe('tab unknown', () => {
    test('errors on unknown tab subcommand', () => {
      const { stderr, exitCode } = runCLI(['tab', 'unknown']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('Unknown tab command: unknown');
      expect(stderr).toContain('Usage: tmuxy tab <command>');
    });
  });
});
