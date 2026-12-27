const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { runGuarded, runWithoutServer } = require('./helpers/plugin-guards');
const { LIST_PANES_OUTPUT, LIST_PANES_JSON } = require('./helpers/fixtures');
const { SOCKET } = require('./helpers/env');

describe('CLI pane subcommands', () => {
  describe('pane list', () => {
    test('lists panes (plain)', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'list']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args[0]).toBe('list-panes');
    });

    test('lists panes --json', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_PANES: LIST_PANES_OUTPUT },
      });
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      const { args } = tmuxCalls[0];
      const columns = args[args.indexOf('-F') + 1].split('\t').length;
      expect(LIST_PANES_OUTPUT.split('\n').map((row) => row.split('\t').length)).toEqual([
        columns,
        columns,
      ]);
      expect(JSON.parse(stdout)).toEqual(LIST_PANES_JSON);
    });

    /**
     * What a plugin reads to follow an agent: the state it declares, and the
     * folder it works in, last on the row so a tab in a folder's name stays
     * in it.
     */
    test('lists each pane --json with its state and folder, a tab in the folder kept', () => {
      const row = '%2\t@1\t80\t24\tclaude\t1\t\t\tneeds-input\t\t\t\t/tmp/a\tb\\c';
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'list', '--json'], {
        env: { MOCK_TMUX_LIST_PANES: row },
      });
      expect(exitCode).toBe(0);
      const { args } = tmuxCalls[0];
      expect(args[args.indexOf('-F') + 1].split('\t').slice(-3)).toEqual([
        '#{@tmuxy-pane-preview}',
        '#{@tmuxy-pane-preview-source}',
        '#{pane_current_path}',
      ]);
      expect(JSON.parse(stdout)).toEqual([
        expect.objectContaining({ id: '%2', state: 'needs-input', cwd: '/tmp/a\tb\\c' }),
      ]);
    });

    test('lists panes --all --json', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'list', '--all', '--json'], {
        env: { MOCK_TMUX_LIST_PANES: LIST_PANES_OUTPUT },
      });
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args).toContain('-s');
      const parsed = JSON.parse(stdout);
      expect(parsed).toEqual(LIST_PANES_JSON);
    });
  });

  describe('pane split', () => {
    test('splits pane (default vertical)', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'split']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u splitw -P -F '##{pane_id}'`,
      ]);
    });

    test('splits pane -h (horizontal), not help', () => {
      // -h is this command's own flag. It used to be swallowed by the shared
      // `--help|-h` case, so the documented horizontal split printed usage and
      // did nothing.
      const { exitCode, tmuxCalls } = runCLI(['pane', 'split', '-h']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u splitw -h -P -F '##{pane_id}'`,
      ]);
    });

    test('splits pane -v (vertical)', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'split', '-v']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u splitw -v -P -F '##{pane_id}'`,
      ]);
    });

    test('splits pane --json outputs paneId JSON', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'split', '-h', '--json']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u splitw -h -P -F '##{pane_id}'`,
      ]);
      expect(JSON.parse(stdout)).toHaveProperty('paneId');
    });
  });

  describe('pane kill', () => {
    const kills = (tmuxCalls) => tmuxCalls.filter((call) => call.args[0] === 'run-shell');
    // A pending question as `pane send` / `pane ask` writes it: base64 JSON.
    const ask = (kind) => Buffer.from(JSON.stringify({ token: 't', kind })).toString('base64');

    test('kills current pane', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'kill']);
      expect(exitCode).toBe(0);
      expect(kills(tmuxCalls).map((c) => c.args)).toEqual([
        ['run-shell', `tmux -L ${SOCKET} -u killp`],
      ]);
    });

    test('kills specific pane', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'kill', '%5']);
      expect(exitCode).toBe(0);
      expect(kills(tmuxCalls).map((c) => c.args)).toEqual([
        ['run-shell', `tmux -L ${SOCKET} -u killp -t '%5'`],
      ]);
    });

    /**
     * The app asks before closing a pane that says it is busy; a script
     * closing it through the CLI is refused the same way, and told how to
     * close it anyway. Nothing is killed.
     */
    test.each([
      ['working', '%5|0|working||claude', '%5 (claude, working)'],
      ['waiting for an answer', '%5|0|needs-input||claude', '%5 (claude, needs-input)'],
      [
        'holding a question',
        `%5|0|idle|${ask('question')}|claude`,
        '%5 (claude, a question pending)',
      ],
    ])('refuses a pane %s, naming it', (_what, row, named) => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['pane', 'kill', '%5'], {
        env: { MOCK_TMUX_GUARD_PANES: `%4|1|working||vim\n${row}` },
      });
      expect(exitCode).toBe(1);
      expect(stderr).toContain(`would end a busy pane: ${named}.`);
      expect(stderr).toContain('--force');
      expect(stderr).not.toContain('%4');
      expect(kills(tmuxCalls)).toEqual([]);
    });

    test.each([
      ['an idle pane', ['%5'], { MOCK_TMUX_GUARD_PANES: '%5|0|idle||zsh' }],
      [
        'a pane under an offer only',
        ['%5'],
        { MOCK_TMUX_GUARD_PANES: `%5|0||${ask('offer')}|zsh` },
      ],
      [
        'a busy pane with --force',
        ['%5', '--force'],
        { MOCK_TMUX_GUARD_PANES: '%5|0|working||claude' },
      ],
      [
        'a busy pane with @tmuxy-confirm-close off',
        ['%5'],
        { MOCK_TMUX_GUARD_PANES: '%5|0|working||claude', MOCK_TMUX_CONFIRM_CLOSE: 'off' },
      ],
      [
        'its own pane, busy or not',
        [],
        { TMUX_PANE: '%5', MOCK_TMUX_GUARD_PANES: '%5|1|working||claude' },
      ],
    ])('closes %s', (_what, args, env) => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'kill', ...args], { env });
      expect(exitCode).toBe(0);
      expect(kills(tmuxCalls)).toHaveLength(1);
    });

    /**
     * A plugin's `pane.close` guard objecting refuses the kill as a busy pane
     * does, naming the objection; both at once are named in one refusal.
     */
    test('refuses a pane a plugin objects to, naming the objection', () => {
      const env = {
        MOCK_TMUX_GUARD_PANES: '%5|0|idle||zsh',
        MOCK_PLUGIN_OBJECTIONS: '2 unpushed commits [git-guard:unpushed]',
      };
      const { stderr, exitCode, tmuxCalls, guards } = runGuarded(['pane', 'kill', '%5'], { env });
      expect(exitCode).toBe(1);
      expect(guards).toEqual(['plugin guard pane.close %5']);
      expect(stderr).toContain(
        'a plugin objects: 2 unpushed commits [git-guard:unpushed]. Pass --force to close it anyway',
      );
      expect(kills(tmuxCalls)).toEqual([]);

      const both = runGuarded(['pane', 'kill', '%5'], {
        env: { ...env, MOCK_TMUX_GUARD_PANES: '%5|0|working||claude' },
      });
      expect(both.exitCode).toBe(1);
      expect(both.stderr).toContain(
        'would end a busy pane: %5 (claude, working); a plugin objects: 2 unpushed commits',
      );
    });

    test.each([
      ['--force', ['%5', '--force'], {}],
      ['@tmuxy-confirm-close off', ['%5'], { MOCK_TMUX_CONFIRM_CLOSE: 'off' }],
      ['its own pane', [], { TMUX_PANE: '%5' }],
    ])('closes a pane a plugin objects to with %s, asking no plugin', (_what, args, extra) => {
      const env = {
        MOCK_TMUX_GUARD_PANES: '%5|1|idle||zsh',
        MOCK_PLUGIN_OBJECTIONS: '2 unpushed commits [git-guard:unpushed]',
        ...extra,
      };
      const { exitCode, tmuxCalls, guards } = runGuarded(['pane', 'kill', ...args], { env });
      expect(exitCode).toBe(0);
      expect(guards).toEqual([]);
      expect(kills(tmuxCalls)).toHaveLength(1);
    });

    test('with no verbs binary to ask, closes the pane without plugin guards', () => {
      const { stderr, exitCode, tmuxCalls } = runWithoutServer(['pane', 'kill', '%5'], {
        MOCK_TMUX_GUARD_PANES: '%5|0|idle||zsh',
        MOCK_PLUGIN_OBJECTIONS: '2 unpushed commits [git-guard:unpushed]',
      });
      expect(stderr).toBe('');
      expect(exitCode).toBe(0);
      expect(kills(tmuxCalls)).toHaveLength(1);
    });

    test('with no target and no pane of its own, guards the active pane only', () => {
      const { stderr, exitCode } = runCLI(['pane', 'kill'], {
        env: { MOCK_TMUX_GUARD_PANES: '%4|0|working||vim\n%5|1|working||claude' },
      });
      expect(exitCode).toBe(1);
      expect(stderr).toContain('%5 (claude, working)');
      expect(stderr).not.toContain('%4');
    });
  });

  describe('pane select', () => {
    test.each([
      ['-U', 'selectp -U'],
      ['-D', 'selectp -D'],
      ['-L', 'selectp -L'],
      ['-R', 'selectp -R'],
    ])('selects pane %s', (dir, expected) => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'select', dir]);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u ${expected}`]);
    });

    test('selects pane by ID', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'select', '%3']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u selectp -t '%3'`]);
    });

    test('errors with no argument', () => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['pane', 'select']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('pane direction or target required');
      expect(tmuxCalls).toHaveLength(0);
    });

    test('a flag it does not know is a usage error', () => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['pane', 'select', '-x']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain("invalid argument '-x'");
      expect(tmuxCalls).toHaveLength(0);
    });

    test('a label naming no pane is exit 3, and selects nothing', () => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['pane', 'select', 'badarg']);
      expect(exitCode).toBe(3);
      expect(stderr).toContain("no pane labeled or titled 'badarg'");
      expect(tmuxCalls.some((call) => call.args[0] === 'run-shell')).toBe(false);
    });
  });

  /** Arguments are spliced into the command line, so only known ones pass. */
  test.each([
    [['pane', 'split', '; send-keys -t %3 id Enter #']],
    [['pane', 'split', '-t', '%3', 'cmd']],
    [['pane', 'resize', '-U', '5;', 'send-keys']],
    [['pane', 'resize', '-x', '10']],
  ])('refuses %p rather than splicing it into the command', (args) => {
    const { exitCode, tmuxCalls } = runCLI(args);
    expect(exitCode).not.toBe(0);
    expect(tmuxCalls.some((call) => call.args[0] === 'run-shell')).toBe(false);
  });

  describe('pane resize', () => {
    test('resizes pane in direction', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'resize', '-U']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u resizep -U`]);
    });

    test('resizes pane with count', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'resize', '-D', '5']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u resizep -D 5`]);
    });

    test('errors with no direction', () => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['pane', 'resize']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('direction required');
      expect(tmuxCalls).toHaveLength(0);
    });
  });

  describe('pane swap', () => {
    test('swaps two panes', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'swap', '%0', '%1']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u swap-pane -s '%0' -t '%1'`,
      ]);
    });

    test('errors with missing arguments', () => {
      const { stderr, exitCode } = runCLI(['pane', 'swap']);
      expect(exitCode).not.toBe(0);
    });
  });

  describe('pane zoom', () => {
    test('toggles zoom', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'zoom']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual(['run-shell', `tmux -L ${SOCKET} -u resizep -Z`]);
    });
  });

  describe('the pane an outside caller acts on', () => {
    // From a script, a test or an SSH agent the CLI has no $TMUX_PANE, and
    // tmux would answer a target-less command with whichever session it
    // touched last — after `pane group add` has parked a member in the
    // hidden stash session, that is the stash, where no client looks. So
    // the CLI asks first, with the server's own preference: an attached
    // real session over an idle one, and never the stash.
    test('resolves the attached real session, skipping the stash', () => {
      const { exitCode, paneResolution, tmuxCalls } = runCLI(['pane', 'break'], {
        env: { MOCK_TMUX_CALLER_PANES: '0\\t__tmuxy_stash\\t%7\\n0\\tidle\\t%3\\n1\\tmain\\t%0' },
      });
      expect(exitCode).toBe(0);
      expect(paneResolution).not.toBeNull();
      expect(paneResolution.args.slice(0, 3)).toEqual(['list-panes', '-a', '-f']);
      // The answer rides to the client run-shell spawns as its TMUX_PANE —
      // run-shell hands it none of its own — and the break names its session
      // rather than trusting tmux's "current" one.
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args[1]).toMatch(
        new RegExp(`^TMUX_PANE=%0 tmux -L ${SOCKET} -u breakp `),
      );
      expect(tmuxCalls[0].args[1]).toContain("breakp -s %0 -t '#{session_id}:'");
    });

    test('a pane of its own is never second-guessed', () => {
      const { paneResolution } = runCLI(['pane', 'break'], {
        env: { TMUX_PANE: '%4' },
      });
      expect(paneResolution).toBeNull();
    });
  });

  describe('pane break', () => {
    test('breaks pane', () => {
      const { exitCode, tmuxCalls } = runCLI(['pane', 'break']);
      expect(exitCode).toBe(0);
      expect(tmuxCalls[0].args).toEqual([
        'run-shell',
        `tmux -L ${SOCKET} -u breakp -t '#{session_id}:' -P -F '##{window_id}'`,
      ]);
    });
  });

  describe('pane capture', () => {
    test('captures current pane (plain)', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'capture'], {
        env: { MOCK_TMUX_CAPTURE: 'hello world' },
      });
      expect(exitCode).toBe(0);
      expect(stdout.trim()).toBe('hello world');
      expect(tmuxCalls).toHaveLength(1);
      expect(tmuxCalls[0].args).toContain('capture-pane');
    });

    test('captures specific pane with --json', () => {
      const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'capture', '%2', '--json'], {
        env: { MOCK_TMUX_CAPTURE: 'pane 2 content' },
      });
      expect(exitCode).toBe(0);
      // The pane's widget tag is read first: a page is captured as its file.
      expect(tmuxCalls).toHaveLength(2);
      expect(tmuxCalls[0].args[0]).toBe('display-message');
      expect(tmuxCalls[1].args).toEqual(['capture-pane', '-p', '-t', '%2']);
      const parsed = JSON.parse(stdout);
      expect(parsed).toEqual({ content: 'pane 2 content', format: 'text', paneId: '%2' });
    });
  });

  /**
   * Both hand their keys to the server binary's `send` verb (`cli-send.test.js`),
   * which strips a paste's controls and asks before typing into another pane
   * (`packages/tmuxy-verbs/src/send_cli/tests.rs`).
   */
  describe('pane send and paste', () => {
    const IN_PANE_1 = {
      TMUX_PANE: '%1',
      MOCK_TMUX_PANE_PID: String(process.pid),
    };

    test('send hands its keys to the send verb', () => {
      const { exitCode, stdout } = runCLI(['pane', 'send', 'ls', 'Enter'], { env: IN_PANE_1 });
      expect(exitCode).toBe(0);
      expect(stdout).toMatch(/mock-server-started send --target %1 .* -- ls Enter/);
    });

    test('paste hands its text, as one argument, to the send verb', () => {
      const { exitCode, stdout } = runCLI(['pane', 'paste', '-t', '%3', 'hello', 'world'], {
        env: IN_PANE_1,
      });
      expect(exitCode).toBe(0);
      expect(stdout).toMatch(/mock-server-started send --target %3 .* --paste -- hello world$/m);
    });

    test('paste takes `--` as the end of its options, not as text', () => {
      const { exitCode, stdout } = runCLI(['pane', 'paste', '-t', '%3', '--', '-1'], {
        env: IN_PANE_1,
      });
      expect(exitCode).toBe(0);
      expect(stdout).toMatch(/mock-server-started send --target %3 .* --paste -- -1$/m);
    });

    test.each([
      [['pane', 'send'], 'keys required'],
      [['pane', 'paste'], 'text required'],
    ])('%j with nothing to type is a usage error', (args, message) => {
      const { stderr, exitCode, tmuxCalls } = runCLI(args);
      expect(exitCode).toBe(2);
      expect(stderr).toContain(message);
      expect(tmuxCalls).toHaveLength(0);
    });
  });

  describe('pane unknown', () => {
    test('errors on unknown pane subcommand', () => {
      const { stderr, exitCode } = runCLI(['pane', 'unknown']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('Unknown pane command: unknown');
      expect(stderr).toContain('Usage: tmuxy pane <command>');
    });
  });
});
