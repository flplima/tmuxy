const fs = require('fs');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { guestMachine } = require('./helpers/guest-verbs');

/**
 * What an agent reads of a page it opened: `pane list --json` names a page
 * pane, and `pane capture` returns its file, not the widget's marker lines.
 * The real CLI scripts and the real `tmuxy-verbs` (with its native verbs)
 * against the mock tmux, which plays a pane whose widget tag, page and data
 * file the test names. The reader is `tmuxy_core::preview::read_page`
 * (tested there); here is the command line, the shapes and the exit codes.
 */

const SOCKET = '/tmp/tmux-1000/page-test';

describe('tmuxy pane list --json and pane capture, on a page', () => {
  let machine;
  let dir;
  let report;
  let board;
  let data;
  let notJson;

  beforeAll(() => {
    machine = guestMachine({ native: true });
    dir = path.join(machine.home, 'pages');
    fs.mkdirSync(dir);
    report = path.join(dir, 'report.md');
    board = path.join(dir, 'board.html');
    data = path.join(dir, 'board.json');
    notJson = path.join(dir, 'broken.json');
    fs.writeFileSync(report, '# Report\n\n<b>as written</b>\n');
    fs.writeFileSync(board, '<h1>Board</h1><script>draw()</script>');
    fs.writeFileSync(data, '{"cards":[1,2]}');
    fs.writeFileSync(notJson, '{nope');
  }, 600_000);

  afterAll(() => machine?.remove());

  /** `tmuxy pane <args>` as a script runs it, on a pane the mock tmux describes by `env`. */
  function pane(args, env = {}) {
    return runCLI(['pane', ...args], {
      cli: machine.cli,
      path: machine.path,
      env: {
        HOME: machine.home,
        MOCK_TMUX_SOCKET_PATH: SOCKET,
        MOCK_TMUX_PANE_WIDGET: 'preview',
        MOCK_TMUX_PANE_PREVIEW: report,
        MOCK_TMUX_PANE_PREVIEW_DATA: '',
        ...env,
      },
    });
  }

  describe('pane list --json', () => {
    const row = (id, widget, file, cwd, source = '') =>
      [id, '@0', '80', '24', 'zsh', '1', '', '', '', widget, file, source, cwd].join('\t');

    test('a page pane names its widget and file, a terminal neither, a plain widget only its tag', () => {
      const rows = [
        row('%1', '', '', '/home/me'),
        row('%2', 'preview', report, '/home/me'),
        row('%3', 'timer', '', '/home/me'),
        row('%4', 'preview', '', '/home/me'),
      ].join('\n');
      const { stdout, exitCode, tmuxCalls } = pane(['list', '--json'], {
        MOCK_TMUX_LIST_PANES: rows,
      });
      expect(exitCode).toBe(0);
      const { args } = tmuxCalls[0];
      expect(args[args.indexOf('-F') + 1].split('\t').slice(-4)).toEqual([
        '#{@tmuxy-pane-widget}',
        '#{@tmuxy-pane-preview}',
        '#{@tmuxy-pane-preview-source}',
        '#{pane_current_path}',
      ]);
      const [terminal, page, widget, ended] = JSON.parse(stdout);
      expect(Object.keys(terminal)).not.toEqual(expect.arrayContaining(['widget']));
      expect('file' in terminal).toBe(false);
      expect(page).toEqual(
        expect.objectContaining({ id: '%2', widget: 'preview', file: report, cwd: '/home/me' }),
      );
      expect(widget).toEqual(
        expect.objectContaining({ id: '%3', widget: 'timer', cwd: '/home/me' }),
      );
      expect('file' in widget).toBe(false);
      expect('source' in page).toBe(false);
      expect(ended).toEqual(expect.objectContaining({ id: '%4', widget: 'preview' }));
      expect('file' in ended).toBe(false);
    });

    test('a tab in the file or in the folder corrupts neither', () => {
      const rows = [
        row('%2', 'preview', '/docs/a\tb.md', '/home/me'),
        row('%3', 'preview', '/docs/a.md', '/home/with\ta tab'),
        row('%4', 'preview', '/docs/a\tb.md', '/home/with\ta tab'),
        row('%5', '', '', '/home/with\ta tab'),
      ].join('\n');
      const { stdout, exitCode } = pane(['list', '--json'], { MOCK_TMUX_LIST_PANES: rows });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout).map((p) => [p.file, p.cwd])).toEqual([
        ['/docs/a\tb.md', '/home/me'],
        ['/docs/a.md', '/home/with\ta tab'],
        ['/docs/a\tb.md', '/home/with\ta tab'],
        [undefined, '/home/with\ta tab'],
      ]);
    });

    test('a page a plugin opened a file in names the file as source, between its file and its folder', () => {
      const rows = [
        row('%2', 'preview', board, '/home/me', '/data/rows.csv'),
        row('%3', 'preview', board, '/home/me'),
      ].join('\n');
      const { stdout, exitCode } = pane(['list', '--json'], { MOCK_TMUX_LIST_PANES: rows });
      expect(exitCode).toBe(0);
      const [opened, plain] = JSON.parse(stdout);
      expect(opened).toEqual(
        expect.objectContaining({ file: board, source: '/data/rows.csv', cwd: '/home/me' }),
      );
      expect(Object.keys(opened).slice(-3)).toEqual(['file', 'source', 'cwd']);
      expect('source' in plain).toBe(false);
    });

    test('a tab in the page, the opened file or the folder, alone or together, corrupts none of them', () => {
      const paths = {
        file: ['/p/page.html', '/p/a\tpage.html', '/p/a\t/page.html'],
        source: ['', '/s/rows.csv', '/s/a\trows.csv'],
        cwd: ['/work', '/work/a\tb'],
      };
      const cases = [];
      for (const file of paths.file)
        for (const source of paths.source)
          for (const cwd of paths.cwd) cases.push({ file, source, cwd });
      const rows = cases.map((c, i) => row(`%${i + 1}`, 'preview', c.file, c.cwd, c.source));
      const { stdout, exitCode } = pane(['list', '--json'], {
        MOCK_TMUX_LIST_PANES: rows.join('\n'),
      });
      expect(exitCode).toBe(0);
      expect(
        JSON.parse(stdout).map((p) => ({ file: p.file, source: p.source ?? '', cwd: p.cwd })),
      ).toEqual(cases);
    });

    test('a tab followed by a slash in the opened file reads as the page file tail, the one case not told', () => {
      const rows = row('%2', 'preview', '/p/page.html', '/work', '/s/a\t/b.csv');
      const { stdout } = pane(['list', '--json'], { MOCK_TMUX_LIST_PANES: rows });
      expect(JSON.parse(stdout)[0]).toEqual(
        expect.objectContaining({ file: '/p/page.html\t/s/a', source: '/b.csv', cwd: '/work' }),
      );
    });

    test('--help names the keys', () => {
      const { stdout } = pane(['list', '--help']);
      expect(stdout).toMatch(/widget/);
      expect(stdout).toMatch(/file/);
      expect(stdout).toMatch(/source/);
    });
  });

  describe('pane capture', () => {
    test("a page prints its file as written, not the widget's marker lines", () => {
      const { stdout, exitCode } = pane(['capture', '%5'], {
        MOCK_TMUX_CAPTURE: '__TMUXY_WIDGET__:preview\n__FILE__:' + report,
      });
      expect(exitCode).toBe(0);
      expect(stdout).toBe('# Report\n\n<b>as written</b>\n');
    });

    test("--json is the terminal's shape and the page's fields", () => {
      const { stdout, exitCode } = pane(['capture', '%5', '--json']);
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual({
        content: '# Report\n\n<b>as written</b>\n',
        format: 'text',
        paneId: '%5',
        widget: 'preview',
        file: report,
        kind: 'markdown',
      });
    });

    test('a page opened with a data file adds its path and value', () => {
      const { stdout, exitCode } = pane(['capture', '%5', '--json'], {
        MOCK_TMUX_PANE_PREVIEW: board,
        MOCK_TMUX_PANE_PREVIEW_DATA: data,
      });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual({
        content: '<h1>Board</h1><script>draw()</script>',
        format: 'text',
        paneId: '%5',
        widget: 'preview',
        file: board,
        kind: 'html',
        dataFile: data,
        data: { cards: [1, 2] },
      });
    });

    test('a page a plugin opened a file in names it as source, and one that is not absolute is none', () => {
      const opened = pane(['capture', '%5', '--json'], {
        MOCK_TMUX_PANE_PREVIEW: board,
        MOCK_TMUX_PANE_PREVIEW_SOURCE: '/data/rows.csv',
      });
      expect(opened.exitCode).toBe(0);
      expect(JSON.parse(opened.stdout)).toEqual(
        expect.objectContaining({ file: board, kind: 'html', source: '/data/rows.csv' }),
      );
      const relative = pane(['capture', '%5', '--json'], {
        MOCK_TMUX_PANE_PREVIEW: board,
        MOCK_TMUX_PANE_PREVIEW_SOURCE: 'rows.csv',
      });
      expect('source' in JSON.parse(relative.stdout)).toBe(false);
    });

    test('a data file that is not JSON is named and has no value', () => {
      const { stdout, exitCode } = pane(['capture', '%5', '--json'], {
        MOCK_TMUX_PANE_PREVIEW: board,
        MOCK_TMUX_PANE_PREVIEW_DATA: notJson,
      });
      expect(exitCode).toBe(0);
      const answer = JSON.parse(stdout);
      expect(answer.dataFile).toBe(notJson);
      expect('data' in answer).toBe(false);
    });

    test.each(['vt', 'html'])('--format %s means nothing for a page: exit 2, and why', (format) => {
      const { stderr, exitCode } = pane(['capture', '%5', '--format', format]);
      expect(exitCode).toBe(2);
      expect(stderr).toContain(`--format ${format} means nothing for a page`);
    });

    test('--trim and --unwrap do nothing to a page', () => {
      const { stdout, exitCode } = pane(['capture', '%5', '--trim', '--unwrap']);
      expect(exitCode).toBe(0);
      expect(stdout).toBe('# Report\n\n<b>as written</b>\n');
    });

    test('a page whose file cannot be read fails with exit 1 and the reason', () => {
      const gone = path.join(dir, 'gone.md');
      const { stderr, exitCode } = pane(['capture', '%5'], { MOCK_TMUX_PANE_PREVIEW: gone });
      expect(exitCode).toBe(1);
      expect(stderr).toContain(gone);
      const json = pane(['capture', '%5', '--json'], { MOCK_TMUX_PANE_PREVIEW: gone });
      expect(json.exitCode).toBe(1);
      expect(JSON.parse(json.stdout)).toEqual(
        expect.objectContaining({ ok: false, code: 1, error: expect.stringContaining(gone) }),
      );
    });

    test('a terminal, and a pane whose preview has ended, capture as before', () => {
      for (const widget of ['', 'other']) {
        const { stdout, exitCode, tmuxCalls } = pane(['capture', '%5', '--json'], {
          MOCK_TMUX_PANE_WIDGET: widget,
          MOCK_TMUX_CAPTURE: 'a screen',
        });
        expect(exitCode).toBe(0);
        expect(JSON.parse(stdout)).toEqual({ content: 'a screen', format: 'text', paneId: '%5' });
        expect(tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-t', '%5']);
      }
      const vt = pane(['capture', '%5', '--format', 'vt'], {
        MOCK_TMUX_PANE_WIDGET: '',
        MOCK_TMUX_CAPTURE: 'a screen',
      });
      expect(vt.exitCode).toBe(0);
      expect(vt.tmuxCalls.at(-1).args).toEqual(['capture-pane', '-p', '-e', '-t', '%5']);
    });
  });
});
