const fs = require('fs');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { guestMachine } = require('./helpers/guest-verbs');
const { waitFor } = require('./helpers/wait');

/**
 * `tmuxy pane call`: the real CLI scripts and the real `tmuxy-verbs` (with
 * its native verbs), against the mock tmux that plays a preview pane. The
 * fixture plugin `tests/fixtures/plugins/e2e-methods` is installed the way
 * `plugin install --path` leaves it, in the lockfile. No client is attached:
 * only the tmux server is asked. What the call checks and runs is
 * `tmuxy_core::plugins::methods`'s (tested there); here is the command line,
 * the exit codes, and that a refused call runs nothing.
 */

const FIXTURE = path.resolve(__dirname, '../fixtures/plugins/e2e-methods');
const PLUGIN = 'e2e-methods';
const OPENERS = path.resolve(__dirname, '../fixtures/plugins/e2e-openers');

describe('tmuxy pane call', () => {
  let machine;
  let dirs;
  let page;
  let data;

  beforeAll(() => {
    machine = guestMachine({ native: true });
    const { home } = machine;
    dirs = {
      config: path.join(home, 'xdg-config', 'tmuxy'),
      state: path.join(home, 'state'),
    };
    // The plugin's folder is reached through a symlink, as a linked one may be.
    const linked = path.join(home, 'linked-plugin');
    fs.symlinkSync(FIXTURE, linked);
    page = path.join(linked, 'pages', 'board.html');
    data = path.join(home, 'board.json');
    fs.mkdirSync(dirs.config, { recursive: true });
    fs.writeFileSync(
      path.join(dirs.config, 'plugins.json'),
      JSON.stringify({
        version: 1,
        plugins: [
          { name: PLUGIN, path: linked },
          { name: 'e2e-openers', path: OPENERS },
        ],
      }),
    );
  }, 600_000);

  afterAll(() => machine?.remove());

  const stateDir = () => path.join(dirs.state, 'plugins', `${PLUGIN}.state`);
  const ranLog = () => path.join(stateDir(), 'ran');

  /** `tmuxy pane call` as a script runs it, on a pane that shows the fixture's page. */
  function call(args, env = {}) {
    return runCLI(['pane', 'call', ...args], {
      cli: machine.cli,
      path: machine.path,
      env: {
        HOME: machine.home,
        XDG_CONFIG_HOME: path.join(machine.home, 'xdg-config'),
        TMUXY_STATE_DIR: dirs.state,
        MOCK_TMUX_PANE_WIDGET: 'preview',
        MOCK_TMUX_PANE_PREVIEW: page,
        MOCK_TMUX_PANE_PREVIEW_DATA: data,
        MOCK_TMUX_SOCKET_PATH: '/tmp/tmux-1000/call-test',
        ...env,
      },
    });
  }

  /**
   * The nudge tmux was told: one empty line pasted into `pane`, in the same
   * command list as the guard that checks the pane still runs the preview.
   * Each entry is a whole `run-shell` line.
   */
  const nudges = (tmuxCalls, pane) =>
    tmuxCalls
      .flatMap(({ args }) => args)
      .filter((arg) => arg.includes(`tmuxy-nudge-${pane.slice(1)}`));

  const forget = () => {
    fs.rmSync(ranLog(), { force: true });
    fs.rmSync(data, { force: true });
  };

  test('--help says what it takes, prints and exits with, and pane --help lists it', () => {
    const { stdout, exitCode, tmuxCalls } = runCLI(['pane', 'call', '--help'], {
      cli: machine.cli,
      path: machine.path,
    });
    expect(exitCode).toBe(0);
    expect(stdout).toContain("Usage: tmuxy pane call <pane> <method> ['<json>'] [--for DURATION]");
    expect(stdout).toContain('tmuxy pane call <pane> --list [--json]');
    expect(stdout).toContain('Nothing runs for 2 and 3');
    expect(tmuxCalls).toEqual([]);
    expect(runCLI(['pane', '--help'], { cli: machine.cli, path: machine.path }).stdout).toMatch(
      /^ {2}call +Run a method of a plugin's page/m,
    );
  });

  test('a method rewrites the data file, and its answer is printed as it is', () => {
    forget();
    const { stdout, stderr, exitCode } = call(['%5', 'rename', '{"name":"Roadmap","color":"red"}']);
    // One line, as the command printed it. The order of an object's keys is
    // not part of the answer.
    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^\{.*\}\n$/);
    expect(JSON.parse(stdout)).toEqual({ renamed: { name: 'Roadmap', color: 'red' } });
    expect(stderr).toContain(`wrote ${data}`);
    expect(JSON.parse(fs.readFileSync(data, 'utf8'))).toEqual({
      last: { name: 'Roadmap', color: 'red' },
    });

    const json = call(['%5', 'rename', '{"name":"Plan"}', '--json']);
    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({ ok: true, output: '{"renamed":{"name":"Plan"}}\n' });
    const ran = fs.readFileSync(ranLog(), 'utf8').trim().split('\n');
    expect(ran.map((line) => JSON.parse(line))).toEqual([
      { name: 'Roadmap', color: 'red' },
      { name: 'Plan' },
    ]);
  });

  test('a method of a plugin that opened a file gets it as TMUXY_PAGE_SOURCE, and only then', () => {
    const rows = path.join(machine.home, 'rows.csv');
    const counted = path.join(machine.home, 'counted.json');
    fs.writeFileSync(rows, 'a,b\n1,2\n3,4\n');
    fs.rmSync(counted, { force: true });
    const opened = {
      MOCK_TMUX_PANE_PREVIEW: path.join(OPENERS, 'pages', 'table.html'),
      MOCK_TMUX_PANE_PREVIEW_DATA: counted,
    };
    const ran = call(['%5', 'count'], { ...opened, MOCK_TMUX_PANE_PREVIEW_SOURCE: rows });
    expect(ran.exitCode).toBe(0);
    expect(ran.stdout).toBe('3\n');
    expect(JSON.parse(fs.readFileSync(counted, 'utf8'))).toMatchObject({
      file: 'rows.csv',
      count: 3,
    });

    for (const source of ['', 'rows.csv']) {
      const none = call(['%5', 'count'], { ...opened, MOCK_TMUX_PANE_PREVIEW_SOURCE: source });
      expect(none.exitCode).toBe(1);
      expect(none.stderr).toContain('no file or data');
    }
  });

  test('a call that ran types the guarded Enter into its pane, whatever its status', () => {
    forget();
    for (const [method, args] of [
      ['rename', '{"name":"x"}'],
      ['fail', '{}'],
    ]) {
      const { tmuxCalls } = call(['%5', method, args]);
      const lines = nudges(tmuxCalls, '%5');
      expect(lines).toHaveLength(1);
      const [line] = lines;
      // The buffer and the guarded paste are one list, and the guard is the
      // one a page's emit line is pasted under.
      expect(line).toMatch(/set-buffer -b tmuxy-nudge-5 '\n' ';' if-shell -F -t %5 /);
      // run-shell expands formats once, so its line doubles each `#`.
      expect(line).toContain('##{==:##{@tmuxy-pane-widget},preview}');
      expect(line).toContain('paste-buffer -d -b tmuxy-nudge-5 -t %5');
      expect(line).toContain('delete-buffer -b tmuxy-nudge-5');
      expect(line).not.toMatch(/send-keys/);
    }
  });

  test('--list and a refused call type nothing', () => {
    forget();
    const list = call(['%5', '--list']);
    expect(list.exitCode).toBe(0);
    expect(nudges(list.tmuxCalls, '%5')).toEqual([]);
    const bad = call(['%5', 'rename', '{}']);
    expect(bad.exitCode).toBe(2);
    expect(nudges(bad.tmuxCalls, '%5')).toEqual([]);
    const shell = call(['%5', 'rename', '{"name":"a"}'], { MOCK_TMUX_PANE_WIDGET: '' });
    expect(shell.exitCode).toBe(3);
    expect(nudges(shell.tmuxCalls, '%5')).toEqual([]);
    const gone = call(['%9', 'rename', '{"name":"a"}'], { MOCK_TMUX_GONE_PANES: '%9' });
    expect(gone.exitCode).toBe(3);
    expect(nudges(gone.tmuxCalls, '%9')).toEqual([]);
  });

  test('a pane is named by id or by label', () => {
    forget();
    const { exitCode, stdout } = call(['board', 'rename', '{"name":"x"}'], {
      MOCK_TMUX_LABELS: '%5\tboard\ttitle\tmain:0',
    });
    expect({ exitCode, stdout }).toEqual({ exitCode: 0, stdout: '{"renamed":{"name":"x"}}\n' });
  });

  test('--list names each method with its title and arguments', () => {
    const text = call(['%5', '--list']);
    expect(text.exitCode).toBe(0);
    expect(text.stdout.split('\n').filter(Boolean)).toEqual([
      'rename\tRename...\tcolor: string?, name: string',
      'reset\tReset board\t',
      'fail\t\t',
      'hang\t\t',
    ]);
    const json = call(['%5', '--list', '--json']);
    const list = JSON.parse(json.stdout);
    expect(list.map((m) => m.name)).toEqual(['rename', 'reset', 'fail', 'hang']);
    expect(list[0].title).toBe('Rename...');
    expect(list[0].args).toEqual([
      { name: 'color', type: 'string', optional: true },
      { name: 'name', type: 'string', optional: false },
    ]);
  });

  test('a command that exits with another status is exit 1, with what it printed', () => {
    const text = call(['%5', 'fail']);
    expect({ exitCode: text.exitCode, stdout: text.stdout }).toEqual({
      exitCode: 1,
      stdout: 'half an answer\n',
    });
    expect(text.stderr).toContain('it broke');
    expect(text.stderr).toContain('exited with status 3');
    const json = call(['%5', 'fail', '--json']);
    expect(json.exitCode).toBe(1);
    expect(JSON.parse(json.stdout)).toMatchObject({
      ok: false,
      code: 1,
      status: 3,
      output: 'half an answer\n',
    });
  });

  test('a refused call is exit 2 or 3, says why, and runs nothing', () => {
    forget();
    const cases = [
      [['%5', 'rename'], 2, 'missing argument name'],
      [['%5', 'rename', '{"name":7}'], 2, 'argument name is not a string'],
      [['%5', 'rename', '{"name":"a","size":1}'], 2, 'unknown argument size'],
      [['%5', 'rename', '["a"]'], 2, 'one JSON object'],
      [['%5', 'rename', 'nope'], 2, 'not JSON'],
      [['%5', 'rename', `{"name":"${'x'.repeat(70 * 1024)}"}`], 2, 'the limit is'],
      [['%5', 'delete', '{}'], 2, 'it has rename, reset, fail, hang'],
      [['%5', 'rename', '{"name":"a"}', '--for', 'soon'], 2, 'not a duration'],
      [['%5'], 2, 'a method (or --list) is required'],
      [['%5', 'rename', '{}', '{}', '{}'], 2, 'too many arguments'],
      [['%5', '--list', 'rename'], 2, 'too many arguments'],
      [['%5', 'rename', '--list'], 2, '--list takes no method'],
    ];
    for (const [args, code, says] of cases) {
      const { exitCode, stderr } = call(args);
      expect({ args: args.map((a) => a.slice(0, 40)), exitCode }).toEqual({
        args: args.map((a) => a.slice(0, 40)),
        exitCode: code,
      });
      expect(stderr).toContain(says);
    }

    const noPane = call(['%9', 'rename', '{"name":"a"}', '--json'], { MOCK_TMUX_GONE_PANES: '%9' });
    expect(noPane.exitCode).toBe(3);
    expect(JSON.parse(noPane.stdout)).toEqual({
      ok: false,
      error: 'no such pane: %9',
      code: 3,
    });
    const shell = call(['%5', 'rename', '{"name":"a"}'], { MOCK_TMUX_PANE_WIDGET: '' });
    expect(shell.exitCode).toBe(3);
    expect(shell.stderr).toContain('not showing a page');
    const elsewhere = call(['%5', 'rename', '{"name":"a"}'], {
      MOCK_TMUX_PANE_PREVIEW: path.join(machine.home, 'other.html'),
    });
    expect(elsewhere.exitCode).toBe(3);

    expect(fs.existsSync(ranLog())).toBe(false);
    expect(fs.existsSync(data)).toBe(false);
  });

  test('a call past --for fails, and what the command started is killed with it', async () => {
    fs.rmSync(path.join(stateDir(), 'hang.pid'), { force: true });
    const { exitCode, stderr } = call(['%5', 'hang', '--for', '1s']);
    expect(exitCode).toBe(1);
    expect(stderr).toContain('timed out after 1s');
    const pid = Number(fs.readFileSync(path.join(stateDir(), 'hang.pid'), 'utf8'));
    const gone = () => {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z');
      } catch {
        return true;
      }
    };
    await waitFor("the command's child to be killed", gone);
  });
});
