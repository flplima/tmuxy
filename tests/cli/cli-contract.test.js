/**
 * The CLI's contract with scripts and agents (`tmuxy --help`, "Exit codes"):
 * every exit code, label targets, `pane run --wait` / `pane wait` handing a
 * program's status through, `--json` on every command, and the caller's pane
 * named on every command that used to go target-less.
 */

const fs = require('fs');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { SOCKET } = require('./helpers/env');

// A caller that really runs in pane %1.
const IN_PANE_1 = {
  TMUX_PANE: '%1',
  MOCK_TMUX_PANE_PID: String(process.pid),
};

const runShells = (calls) => calls.filter((c) => c.args[0] === 'run-shell').map((c) => c.args[1]);

describe('exit codes', () => {
  test('0 ok, and the help documents every code', () => {
    const { stdout, exitCode } = runCLI(['--help']);
    expect(exitCode).toBe(0);
    for (const line of [
      '0    ok',
      '2    bad command line',
      '3    target not found',
      '4    no tmux server',
      '130  interrupted',
    ]) {
      expect(stdout).toContain(line);
    }
  });

  test('2: a bad command line, before anything reaches tmux', () => {
    for (const args of [
      ['frobnicate'],
      ['pane', 'frob'],
      ['pane', 'resize'],
      ['pane', 'run'],
      ['tab', 'select'],
    ]) {
      const { exitCode, tmuxCalls } = runCLI(args);
      expect({ args, exitCode }).toEqual({ args, exitCode: 2 });
      expect(runShells(tmuxCalls)).toEqual([]);
    }
  });

  test('4: no tmux server on the socket, for a query and for a mutation', () => {
    const env = { MOCK_TMUX_NO_SERVER: '1' };
    const list = runCLI(['pane', 'list'], { env });
    expect(list.exitCode).toBe(4);
    expect(list.stderr).toContain(`no tmux server on socket '${SOCKET}'`);

    const split = runCLI(['pane', 'split'], { env });
    expect(split.exitCode).toBe(4);
    expect(split.stderr).toContain('no tmux server');

    const json = runCLI(['pane', 'split', '--json'], { env });
    expect(json.exitCode).toBe(4);
    expect(JSON.parse(json.stdout)).toEqual({
      ok: false,
      error: `no tmux server on socket '${SOCKET}'`,
      code: 4,
    });
  });

  test('1: tmux refused the command', () => {
    const { exitCode } = runCLI(['pane', 'kill', '%7'], { env: { MOCK_TMUX_EXIT_CODE: '1' } });
    expect(exitCode).toBe(1);
  });
});

describe('label targets', () => {
  const LABELS = ['%1\t\tzsh\tmain:0', '%4\tlogs\tnpm\tmain:1', '%5\ttests\tjest\tmain:1'].join(
    '\\n',
  );

  // tmux seeds every untitled pane's title with the host name, so a raw
  // `#{pane_title}` made the host name a label of every such pane: the title
  // is read as the app sets it, the seed filtered out.
  test('a title is read without the host name tmux seeds it with', () => {
    const { tmuxCalls } = runCLI(['pane', 'kill', 'logs'], { env: { MOCK_TMUX_LABELS: LABELS } });
    const listing = tmuxCalls.find((c) => c.args[0] === 'list-panes');
    expect(listing.args.join(' ')).toContain('#{?#{==:#{pane_title},#{host}},,#{pane_title}}');
  });

  test('a label naming one pane is that pane', () => {
    const { exitCode, tmuxCalls, stdout } = runCLI(['pane', 'kill', 'logs', '--json'], {
      env: { MOCK_TMUX_LABELS: LABELS },
    });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls)).toEqual([`tmux -L ${SOCKET} -u killp -t '%4'`]);
    expect(JSON.parse(stdout)).toEqual({ ok: true, paneId: '%4' });
  });

  test('a pane title is a label too, after the @tmuxy-label option', () => {
    const { exitCode, tmuxCalls } = runCLI(['pane', 'select', 'jest'], {
      env: { MOCK_TMUX_LABELS: LABELS },
    });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls)).toEqual([`tmux -L ${SOCKET} -u selectp -t '%5'`]);
  });

  test('3: no such label, and nothing changed', () => {
    const { exitCode, stderr, tmuxCalls } = runCLI(['pane', 'kill', 'build'], {
      env: { MOCK_TMUX_LABELS: LABELS },
    });
    expect(exitCode).toBe(3);
    expect(stderr).toContain("no pane labeled or titled 'build'");
    expect(runShells(tmuxCalls)).toEqual([]);
  });

  test('3: two panes labeled the same — both listed, nothing changed', () => {
    const env = {
      MOCK_TMUX_LABELS: ['%4\tlogs\tnpm\tmain:1', '%6\tlogs\ttail\tother:0'].join('\\n'),
    };
    const text = runCLI(['pane', 'kill', 'logs'], { env });
    expect(text.exitCode).toBe(3);
    expect(text.stderr).toContain("'logs' names 2 panes; nothing changed");
    expect(text.stderr).toContain('%4');
    expect(text.stderr).toContain('%6');
    expect(runShells(text.tmuxCalls)).toEqual([]);

    const json = runCLI(['pane', 'kill', 'logs', '--json'], { env });
    expect(json.exitCode).toBe(3);
    expect(JSON.parse(json.stdout)).toEqual({
      ok: false,
      error: "'logs' names 2 panes; nothing changed",
      code: 3,
      matches: [
        { paneId: '%4', tab: 'main:1' },
        { paneId: '%6', tab: 'other:0' },
      ],
    });
    expect(runShells(json.tmuxCalls)).toEqual([]);
  });

  test('a tmux id is never looked up as a label', () => {
    const { tmuxCalls } = runCLI(['pane', 'kill', '%9']);
    // The close guard reads the pane's state and the reaper records its pid; no call asks for labels.
    expect(tmuxCalls.map((c) => c.args[0])).toEqual([
      'show-options',
      'list-panes',
      'display-message',
      'run-shell',
    ]);
    expect(tmuxCalls.some((c) => c.args.join(' ').includes('#{@tmuxy-label}'))).toBe(false);
  });

  test('pane send -t takes a label, and says so when none matches', () => {
    const sent = runCLI(['pane', 'send', '-t', 'tests', 'ls', 'Enter'], {
      env: {
        ...IN_PANE_1,
        MOCK_TMUX_LABELS: LABELS,
        MOCK_TMUX_PANE_ID: '%5',
      },
    });
    expect(sent.exitCode).toBe(0);
    // The resolved pane is what the server binary's `send` verb types into.
    expect(sent.stdout).toMatch(/mock-server-started send --target %5 /);

    const none = runCLI(['pane', 'send', '-t', 'nope', 'ls'], {
      env: { ...IN_PANE_1, MOCK_TMUX_LABELS: LABELS },
    });
    expect(none.exitCode).toBe(3);
  });

  test('a tab is named by its name as well, uniquely', () => {
    const names = { MOCK_TMUX_TAB_NAMES: ['@0\tmain\ttmuxy', '@3\teditor\ttmuxy'].join('\\n') };
    const one = runCLI(['tab', 'select', 'editor'], { env: names });
    expect(one.exitCode).toBe(0);
    expect(runShells(one.tmuxCalls)).toEqual([`tmux -L ${SOCKET} -u select-window -t '@3'`]);

    const none = runCLI(['tab', 'kill', 'logs'], { env: names });
    expect(none.exitCode).toBe(3);
    expect(runShells(none.tmuxCalls)).toEqual([]);
  });
});

describe('the caller’s pane is the target', () => {
  // tmux resolves a target-less command from an unattached client to the
  // session's CURRENT window — so from a pane whose tab is not the active
  // one, `pane split` used to split the active tab.
  test.each([
    [['pane', 'split', '-h'], "splitw -h -t %1 -P -F '##{pane_id}'"],
    [['pane', 'kill'], 'killp -t %1'],
    [['pane', 'select', '-R'], 'selectp -R -t %1'],
    [['pane', 'zoom'], 'resizep -Z -t %1'],
    [['pane', 'resize', '-U', '5'], 'resizep -t %1 -U 5'],
    [['pane', 'break'], "breakp -s %1 -t '#{session_id}:' -P -F '##{window_id}'"],
    [
      ['tab', 'kill'],
      `killw -t %1 \\; run-shell 'bash ${path.resolve(__dirname, '../../packages/tmuxy-cli/bin/tmuxy')}/pane-group gc'`,
    ],
    [['tab', 'next'], 'next-window -t %1'],
    [['tab', 'rename', 'y'], "rename-window -t %1 -- 'y'"],
    [['tab', 'layout', 'tiled'], "select-layout -t %1 -- 'tiled'"],
  ])('%j names pane %%1', (args, expected) => {
    const { exitCode, tmuxCalls } = runCLI(args, { env: IN_PANE_1 });
    expect(exitCode).toBe(0);
    expect(runShells(tmuxCalls)).toEqual([`TMUX_PANE=%1 tmux -L ${SOCKET} -u ${expected}`]);
  });

  test('capture reads the caller’s pane, and list its tab, not the active one', () => {
    const capture = runCLI(['pane', 'capture'], { env: IN_PANE_1 });
    expect(capture.tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-t', '%1']);
    const list = runCLI(['pane', 'list'], { env: IN_PANE_1 });
    expect(list.tmuxCalls[0].args).toEqual(['list-panes', '-t', '%1']);
  });
});

describe('pane run', () => {
  const runStatus = (status, args = []) =>
    runCLI(['pane', 'run', '--wait', ...args, '--', 'false'], {
      env: { ...IN_PANE_1, MOCK_TMUX_RUN_STATUS: String(status) },
    });

  test('`-- false` exits 1 and `-- true` exits 0, so a script can branch', () => {
    expect(runStatus(1).exitCode).toBe(1);
    expect(runStatus(0).exitCode).toBe(0);
    expect(runStatus(7).exitCode).toBe(7);
  });

  test('splits below the caller, with the options as tmux flags, and prints the pane', () => {
    const { exitCode, stdout, tmuxCalls } = runCLI(
      [
        'pane',
        'run',
        '--split',
        'right',
        '--ratio',
        '30',
        '--cwd',
        '/tmp/x y',
        '--focus=false',
        '--label',
        'logs',
        '--',
        'npm',
        'test',
      ],
      { env: IN_PANE_1 },
    );
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe('%99');
    // The label and the focus going back ride in the split's own list.
    const [split, ...more] = runShells(tmuxCalls);
    expect(more).toEqual([]);
    const onTheSocket = `TMUX_PANE=%1 tmux -L ${SOCKET} -u `;
    expect(split.startsWith(onTheSocket)).toBe(true);
    expect(split.slice(onTheSocket.length)).toMatch(
      /^splitw -t %1 -h -l 30% -c '\/tmp\/x y' -P -F '##\{pane_id\}' 'bash [^']*\/tmuxy-run\.[^/]+\/run\.sh' \\; set-option -p @tmuxy-label 'logs' \\; selectp -l$/,
    );
  });

  test('the command reaches the wrapper word for word: a quoted word stays one word', () => {
    const { exitCode, tmuxCalls } = runCLI(
      ['pane', 'run', '--', 'sh', '-c', 'echo hello from logs; sleep 300'],
      { env: IN_PANE_1 },
    );
    expect(exitCode).toBe(0);
    const [split] = runShells(tmuxCalls);
    // Under $TMPDIR (macOS: /var/folders/…/T/), never a fixed /tmp.
    const wrapper = /'bash ([^']*\/tmuxy-run\.[^/]+\/run\.sh)'/.exec(split)[1];
    const script = fs.readFileSync(wrapper, 'utf8');
    fs.rmSync(path.dirname(wrapper), { recursive: true, force: true });
    expect(script).toContain('sh -c echo\\ hello\\ from\\ logs\\;\\ sleep\\ 300');
  });

  test('--json: the pane, and with --wait the status', () => {
    const made = runCLI(['pane', 'run', '--json', '--', 'true'], { env: IN_PANE_1 });
    expect(JSON.parse(made.stdout)).toEqual({ ok: true, paneId: '%99' });

    const waited = runStatus(3, ['--json']);
    expect(waited.exitCode).toBe(3);
    expect(JSON.parse(waited.stdout)).toEqual({
      ok: false,
      error: 'command in %99 exited with status 3',
      code: 3,
      paneId: '%99',
      status: 3,
    });
  });

  test('--for gives up with exit 1 when the program is still running', () => {
    const { exitCode, stderr } = runCLI(
      ['pane', 'run', '--wait', '--for', '1s', '--', 'sleep', '9'],
      {
        env: IN_PANE_1,
      },
    );
    expect(exitCode).toBe(1);
    expect(stderr).toContain('still running');
  });

  test('a bad duration, split or label is a usage error', () => {
    expect(runCLI(['pane', 'run', '--for', 'soon', '--', 'true']).exitCode).toBe(2);
    expect(runCLI(['pane', 'run', '--split', 'left', '--', 'true']).exitCode).toBe(2);
    expect(runCLI(['pane', 'run', '--label', 'a\tb', '--', 'true']).exitCode).toBe(2);
  });

  // `_resolve_target` hands tmux ids, leading digits, `:`, `.` and `{…}`
  // straight to tmux, so a pane given such a label could never be named by it.
  test.each(['build.log', '2fa', 'api:logs', '%5', '@1', '$0', '{last}'])(
    '--label %j is refused with exit 2 and nothing sent to tmux',
    (label) => {
      const { exitCode, stdout, stderr, tmuxCalls } = runCLI([
        'pane',
        'run',
        '--json',
        '--label',
        label,
        '--',
        'true',
      ]);
      expect({ exitCode, stderr }).toEqual({ exitCode: 2, stderr: '' });
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, code: 2 });
      expect(JSON.parse(stdout).error).toContain('looks like a tmux target');
      expect(tmuxCalls).toEqual([]);
    },
  );
});

describe('pane wait', () => {
  test('keeps the pane open, then exits with the program’s status', () => {
    const { exitCode, tmuxCalls, stdout } = runCLI(['pane', 'wait', '%4', '--json'], {
      env: { MOCK_TMUX_PANE_DEAD: '1', MOCK_TMUX_PANE_DEAD_STATUS: '2' },
    });
    expect(exitCode).toBe(2);
    expect(runShells(tmuxCalls)).toEqual([
      `tmux -L ${SOCKET} -u set-option -p -t '%4' remain-on-exit on`,
    ]);
    expect(JSON.parse(stdout)).toEqual({
      ok: false,
      error: 'command in %4 exited with status 2',
      code: 2,
      paneId: '%4',
      status: 2,
    });
  });

  test('--for: exit 1 once the time is up', () => {
    const { exitCode, stderr } = runCLI(['pane', 'wait', '%4', '--for', '1s']);
    expect(exitCode).toBe(1);
    expect(stderr).toContain('still running in %4 after 1s');
  });

  test('3: no such pane', () => {
    const { exitCode } = runCLI(['pane', 'wait', '%4'], { env: { MOCK_TMUX_EXIT_CODE: '1' } });
    expect(exitCode).toBe(3);
  });

  // tmux answers a closed pane's display-message for no pane (or, with a
  // client attached, for its default pane) and exits 0: the CLI checks the
  // id that answered.
  test('3: a pane closed since, whose read tmux answers anyway', () => {
    const { exitCode, stderr } = runCLI(['pane', 'wait', '%4'], {
      env: { MOCK_TMUX_GONE_PANES: '%4' },
    });
    expect(exitCode).toBe(3);
    expect(stderr).toContain('no such pane: %4');
  });
});

describe('pane capture', () => {
  test('--trim drops trailing spaces and blank lines', () => {
    const { stdout } = runCLI(['pane', 'capture', '--trim'], {
      env: { MOCK_TMUX_CAPTURE: 'one  \ntwo\n\n   \n' },
    });
    expect(stdout).toBe('one\ntwo\n');
  });

  test('-t names the pane, by id or by label, like every other verb', () => {
    const byId = runCLI(['pane', 'capture', '-t', '%2']);
    expect(byId.tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-t', '%2']);
    const byLabel = runCLI(['pane', 'capture', '-t', 'logs'], {
      env: { MOCK_TMUX_LABELS: '%1\t\tzsh\tmain:0\n%4\tlogs\tnpm\tmain:1' },
    });
    expect(byLabel.tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-t', '%4']);
    expect(runCLI(['pane', 'capture', '-t']).exitCode).toBe(2);
  });

  test('--unwrap and --format vt are capture-pane’s -J and -e', () => {
    const { tmuxCalls } = runCLI(['pane', 'capture', '--unwrap', '--format', 'vt', '%2']);
    expect(tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-J', '-e', '-t', '%2']);
  });

  test('--unwrap drops trailing spaces that tmux -J keeps', () => {
    const { stdout } = runCLI(['pane', 'capture', '--unwrap'], {
      env: { MOCK_TMUX_CAPTURE: 'red   \n\nblue  ' },
    });
    expect(stdout).toBe('red\n\nblue\n');
  });

  // The HTML itself is tmuxy-core's (capture_html, with its tests); the guest
  // suite runs it for real (cli-guest-verbs.test.js).
  test('--format html hands the colour capture to the server binary and prints its answer', () => {
    const capture = '\x1b[1;31mFAIL\x1b[0m <a>';
    const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'capture', '--format', 'html'], {
      env: { MOCK_TMUX_CAPTURE: capture },
    });
    expect(exitCode).toBe(0);
    expect(tmuxCalls[0].args).toEqual(['capture-pane', '-p', '-e']);
    expect(stdout).toBe(`html-of[${capture}\n]\n`);
    const json = runCLI(['pane', 'capture', '--format', 'html', '--json'], {
      env: { MOCK_TMUX_CAPTURE: capture },
    });
    expect(JSON.parse(json.stdout)).toEqual({
      content: `html-of[${capture}\n]`,
      format: 'html',
      paneId: '',
    });
  });

  test('--json carries the format', () => {
    const { stdout } = runCLI(['pane', 'capture', '--format', 'vt', '--json'], {
      env: { MOCK_TMUX_CAPTURE: 'a' },
    });
    expect(JSON.parse(stdout)).toEqual({ content: 'a', format: 'vt', paneId: '' });
  });
});

describe('--json on every command', () => {
  test.each([
    [['pane', 'kill', '%2'], { ok: true, paneId: '%2' }],
    [['pane', 'select', '-U'], { ok: true, direction: '-U' }],
    [['pane', 'swap', '%0', '%1'], { ok: true, src: '%0', dst: '%1' }],
    [['pane', 'zoom'], { ok: true }],
    [['pane', 'break'], { ok: true, tabId: '@99' }],
    [['tab', 'kill', '@2'], { ok: true, tabId: '@2' }],
    [['tab', 'rename', 'x'], { ok: true, name: 'x' }],
    [['tab', 'layout', 'tiled'], { ok: true, layout: 'tiled' }],
    [['nav', 'left'], { ok: true, direction: 'left' }],
    [['--version'], { ok: true, version: expect.stringMatching(/^\d+\.\d+\.\d+/) }],
  ])('%j --json', (args, expected) => {
    const { stdout, exitCode } = runCLI([...args, '--json']);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual(expected);
  });

  /** `pane send`'s own answer is the `send` verb's, asked for with `--json`. */
  test('pane state answers with the pane, and send asks its verb for JSON', () => {
    const state = runCLI(['pane', 'state', 'working', '--json'], { env: IN_PANE_1 });
    expect(JSON.parse(state.stdout)).toEqual({ ok: true, paneId: '%1', state: 'working' });
    const send = runCLI(['pane', 'send', 'ls', '--json'], { env: IN_PANE_1 });
    expect(send.stdout).toMatch(/mock-server-started send --target %1 .* --json -- ls/);
  });

  test('a failure is one object on stdout, with the exit code', () => {
    const { stdout, stderr, exitCode } = runCLI(['pane', 'frob', '--json']);
    expect(exitCode).toBe(2);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual({ ok: false, error: 'Unknown pane command: frob', code: 2 });
  });

  // A script's own usage errors keep the contract too.
  test.each([
    [['pane', 'send', '--frob', 'x'], "unknown option '--frob'"],
    [['pane', 'send', '--timeout', 'soon', 'x'], '--timeout takes a positive'],
    [['open', '--frob'], 'Unknown option: --frob'],
  ])('%j --json is a bad command line, in JSON', (args, error) => {
    const { stdout, exitCode } = runCLI([...args, '--json'], { env: IN_PANE_1 });
    expect(exitCode).toBe(2);
    const answer = JSON.parse(stdout);
    expect(answer).toMatchObject({ ok: false, code: 2 });
    expect(answer.error).toContain(error);
  });

  // A verb answers for itself: `--json` is handed on.
  test.each([
    [['session', 'snapshots'], 'session snapshots --json'],
    [['session', 'save', 'work'], 'session save --json work'],
    [['agent', 'status'], 'agent status --json'],
  ])('%j --json asks its verb for JSON', (args, verb) => {
    const { stdout, exitCode } = runCLI([...args, '--json']);
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(`mock-server-started ${verb}`);
  });
});
