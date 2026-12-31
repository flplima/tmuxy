const fs = require('fs');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { startPreview, makeFifo } = require('./helpers/run-preview');
const { withScratchDir } = require('./helpers/env');
const { waitFor } = require('./helpers/wait');

const OPTION = '@tmuxy-pane-preview-data';
const NET_OPTION = '@tmuxy-pane-preview-net';
const PANE_ENV = { TMUX_PANE: '%1', MOCK_TMUX_PANE_PID: String(process.pid) };

/** A scratch folder holding a page, a markdown document and a few things a data file must not be. */
function inFolder(fn) {
  return withScratchDir('tmuxy-preview-data-', (home) => {
    const dir = fs.realpathSync(home);
    fs.writeFileSync(path.join(dir, 'report.html'), '<!doctype html><title>Report</title>\n');
    fs.writeFileSync(path.join(dir, 'notes.md'), '# notes\n');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not json\n');
    fs.writeFileSync(path.join(dir, 'real.json'), '{}\n');
    fs.symlinkSync(path.join(dir, 'real.json'), path.join(dir, 'link.json'));
    fs.mkdirSync(path.join(dir, 'folder.json'));
    return fn(dir);
  });
}

/** What the data option was told to be, in order: a path, or null for an unset. */
function dataOption(preview) {
  return preview
    .tmuxCommands()
    .filter((command) => command.includes(OPTION))
    .map((command) => {
      if (command.includes(`set-option -p -u`)) return null;
      return new RegExp(`${OPTION} '?([^' ]+)'?`).exec(command)[1];
    });
}

const dataLine = (frame) => frame.lines.find((line) => line.startsWith('__DATA__:'));
const revLine = (frame) => frame.lines.find((line) => line.startsWith('__REV__:'));

describe('tmuxy open --data', () => {
  test.each([['open'], ['widget', 'preview']])('%s --help names --data', (...cmd) => {
    const { stdout, exitCode, tmuxCalls } = runCLI([...cmd, '--help']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain(`Usage: tmuxy ${cmd.join(' ')} [--net] [--no-theme] [--data <file>]`);
    expect(stdout).toMatch(/--data <file>\n\s+a \.json file/);
    expect(tmuxCalls).toEqual([]);
  });

  test('is a usage error with a markdown document, before tmux is told anything', () =>
    inFolder((dir) => {
      const { stderr, exitCode, tmuxCalls } = runCLI(
        ['open', '--data', path.join(dir, 'real.json'), path.join(dir, 'notes.md')],
        { env: PANE_ENV },
      );
      expect(exitCode).toBe(2);
      expect(stderr).toContain('--data is for a page');
      expect(tmuxCalls).toEqual([]);
    }));

  test('needs a file', () => {
    const { stderr, exitCode } = runCLI(['open', '--data']);
    expect(exitCode).toBe(2);
    expect(stderr).toContain('--data needs a file');
  });

  test.each([
    [
      '--data with a markdown document',
      ['notes.md', '--data', 'real.json'],
      2,
      '--data is for a page',
    ],
    [
      'a data file that is not .json',
      ['report.html', '--data', 'notes.txt'],
      1,
      'a data file is a .json file',
    ],
    ['an unknown option', ['report.html', '--bogus'], 2, 'Unknown option: --bogus'],
    ['--data with no file', ['report.html', '--data'], 2, '--data needs a file'],
    ['a second file', ['report.html', 'notes.md'], 2, 'a preview shows one file'],
    ['a second file after --', ['report.html', '--', 'notes.md'], 2, 'a preview shows one file'],
  ])('an option after the file is read like one before it: %s', (_, words, code, message) =>
    inFolder((dir) => {
      const inDir = (word) => (word.startsWith('-') ? word : path.join(dir, word));
      const { stderr, exitCode, tmuxCalls } = runCLI(['open', ...words.map(inDir)], {
        env: PANE_ENV,
      });
      expect(exitCode).toBe(code);
      expect(stderr).toContain(message);
      expect(tmuxCalls).toEqual([]);
    }),
  );

  test(
    'options after the file do what they do before it: --data, --net and --no-theme',
    () =>
      inFolder(async (dir) => {
        const data = path.join(dir, 'state.json');
        fs.writeFileSync(data, '{"done":1}\n');
        // The file beside the page is there too: the named one wins.
        fs.writeFileSync(path.join(dir, 'report.data.json'), '{"done":0}\n');
        const preview = startPreview(
          dir,
          path.join(dir, 'report.html'),
          '%5',
          undefined,
          [],
          ['--data', data, '--net', '--no-theme'],
        );
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          expect(dataLine(first)).not.toBe('__DATA__:missing');
          expect(first.lines).toContain('__NO_THEME__');
          expect(dataOption(preview)).toEqual([data]);
          const net = preview.tmuxCommands().filter((command) => command.includes(NET_OPTION));
          expect(net).toHaveLength(1);
          expect(net[0]).toContain(`set-option -p -t '%5' ${NET_OPTION} 1 ;`);
        } finally {
          await preview.stop();
        }
      }),
    30000,
  );

  test.each([
    ['a name that is not .json', 'notes.txt', 'a data file is a .json file'],
    ['a symlink', 'link.json', 'a symlink cannot be a data file'],
    ['a directory', 'folder.json', 'a data file is a regular file'],
    ['a folder that is not there', 'gone/state.json', 'the folder of the data file is not there'],
  ])('refuses %s, before tmux is told anything', (_, name, message) =>
    inFolder((dir) => {
      const { stderr, exitCode, tmuxCalls } = runCLI(
        ['open', `--data=${path.join(dir, name)}`, path.join(dir, 'report.html')],
        { env: PANE_ENV },
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain(message);
      expect(tmuxCalls).toEqual([]);
    }),
  );

  test('refuses a name with a newline', () =>
    inFolder((dir) => {
      const { stderr, exitCode, tmuxCalls } = runCLI(
        ['open', '--data', path.join(dir, 'a\nb.json'), path.join(dir, 'report.html')],
        { env: PANE_ENV },
      );
      expect(exitCode).toBe(1);
      expect(stderr).toContain('a newline');
      expect(tmuxCalls).toEqual([]);
    }));

  /**
   * The agent opens the page first and writes the data after: the option
   * holds the path of a file that is not there yet, the frame says so, and
   * writing the file draws a frame with a new data line and the same
   * revision, since a new revision reloads the page. The data lives in
   * another folder than the page's, and its write is seen there.
   */
  test(
    'a data file in another folder, not there yet, is seen once written, and the page keeps its revision',
    () =>
      inFolder(async (dir) => {
        fs.mkdirSync(path.join(dir, 'elsewhere'));
        const data = path.join(dir, 'elsewhere', 'state.json');
        const preview = startPreview(dir, path.join(dir, 'report.html'), '%5', undefined, [
          '--data',
          path.join(dir, 'elsewhere', '..', 'elsewhere', 'state.json'),
        ]);
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          expect(dataLine(first)).toBe('__DATA__:missing');
          expect(dataOption(preview)).toEqual([data]);

          fs.writeFileSync(data, '{"done":40}\n');
          const second = await preview.waitForFrame(
            'a frame with the data written',
            (f) => dataLine(f) && dataLine(f) !== '__DATA__:missing',
          );
          expect(revLine(second)).toBe(revLine(first));

          fs.writeFileSync(data, '{"done":41}\n');
          const third = await preview.waitForFrame(
            'a frame with the data written again',
            (f) => dataLine(f) && ![dataLine(first), dataLine(second)].includes(dataLine(f)),
          );
          expect(revLine(third)).toBe(revLine(first));

          fs.renameSync(data, `${data}.old`);
          const gone = await preview.waitForFrame(
            'a frame with the data removed',
            (f) => dataLine(f) === '__DATA__:missing' && f !== first,
          );
          expect(revLine(gone)).toBe(revLine(first));
        } finally {
          await preview.stop();
        }
      }),
    60000,
  );

  test(
    'a file renamed into place is seen, and a page change leaves the data line as it was',
    () =>
      inFolder(async (dir) => {
        const data = path.join(dir, 'state.json');
        fs.writeFileSync(data, '{"a":1}\n');
        const page = path.join(dir, 'report.html');
        const preview = startPreview(dir, page, '%5', undefined, ['--data', data]);
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          const staged = path.join(dir, 'staged.json');
          fs.writeFileSync(staged, '{"a":2}\n');
          fs.utimesSync(staged, new Date(0), new Date(0));
          fs.renameSync(staged, data);
          const renamed = await preview.waitForFrame(
            'a frame with the data renamed into place',
            (f) => dataLine(f) && dataLine(f) !== dataLine(first),
          );
          expect(revLine(renamed)).toBe(revLine(first));

          fs.writeFileSync(page, '<!doctype html><title>Changed</title>\n');
          const changed = await preview.waitForFrame(
            'a frame with the page changed',
            (f) => revLine(f) && revLine(f) !== revLine(first),
          );
          expect(dataLine(changed)).toBe(dataLine(renamed));
        } finally {
          await preview.stop();
        }
      }),
    60000,
  );

  /**
   * Which data file applies, and what tmux is told about it: the page's own
   * beside it, none for a page that may reach the network or for a
   * document, and the flag over the page's own. The option goes away with
   * the preview.
   */
  test.each([
    ['no flag, a page', 'report.html', [], 'report.data.json', true],
    ['no flag, `--net`', 'report.html', ['--net'], null, false],
    ['no flag, a markdown document', 'notes.md', [], null, false],
    [
      'the flag over the page\u2019s own',
      'report.html',
      ['--data', 'other.json'],
      'other.json',
      true,
    ],
  ])('%s', (_, doc, flags, wanted, shows) =>
    inFolder(async (dir) => {
      fs.writeFileSync(path.join(dir, 'report.data.json'), '{"own":true}\n');
      const given = flags.map((flag) => (flag.endsWith('.json') ? path.join(dir, flag) : flag));
      const preview = startPreview(dir, path.join(dir, doc), '%5', undefined, given);
      let frame;
      try {
        frame = await preview.waitForFrame('a first frame', (f) => revLine(f));
        const set = dataOption(preview);
        expect(set[0]).toEqual(wanted && path.join(dir, wanted));
        expect(Boolean(dataLine(frame))).toBe(shows);
      } finally {
        await preview.stop();
      }
      // The widget's own exit unsets it again.
      expect(dataOption(preview).pop()).toBeNull();
    }),
  );

  test(
    'a still page with a data file is not read every second',
    () =>
      inFolder(async (dir) => {
        const data = path.join(dir, 'report.data.json');
        fs.writeFileSync(data, '{}\n');
        const preview = startPreview(dir, path.join(dir, 'report.html'), '%5');
        try {
          await preview.waitForFrame('a first frame', (f) => dataLine(f));
          await preview.waitUntilNotRead(2500);
          const reads = preview.reads();
          fs.writeFileSync(data, '{"seen":1}\n');
          await waitFor('the data read again', () => preview.reads() > reads);
        } finally {
          await preview.stop();
        }
      }),
    60000,
  );

  /**
   * The host types one empty line after a page's method ended, to have the
   * preview look at its files now (`preview::nudge_commands`). The harness
   * cannot show it looks sooner than its next second without a limit on how
   * fast this machine is, so this holds what it can: the line is not an
   * input (a listener sees nothing, the page keeps its revision), and the
   * data written is shown.
   */
  test(
    'an empty line is not an input: the data written is shown and nothing is received',
    () =>
      inFolder(async (dir) => {
        const data = path.join(dir, 'state.json');
        fs.writeFileSync(data, '{"a":1}\n');
        const preview = startPreview(dir, path.join(dir, 'report.html'), '%5', undefined, [
          '--data',
          data,
        ]);
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          fs.writeFileSync(data, '{"a":2}\n');
          preview.type('');
          const second = await preview.waitForFrame(
            'a frame with the data written',
            (f) => dataLine(f) && dataLine(f) !== dataLine(first),
          );
          expect(revLine(second)).toBe(revLine(first));
          preview.type('{"after":true}');
          await waitFor('the line after the empty one', () => preview.received().length > 0);
          expect(preview.received()).toEqual(['{"after":true}']);
        } finally {
          await preview.stop();
        }
      }),
    60000,
  );

  test(
    'a pane of 6 rows keeps the marker lines, the data line among them, past the lines it receives',
    () =>
      inFolder(async (dir) => {
        const size = { rows: 6, cols: 60 };
        const preview = startPreview(dir, path.join(dir, 'report.html'), '%5', size);
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          const sent = Array.from({ length: 12 }, (__, n) => JSON.stringify({ n }));
          for (const line of sent) preview.type(line);
          const fitted = await preview.waitForFrame(
            'the frame that shows the last line received',
            (f) => f.lines.includes(sent[sent.length - 1]),
          );
          expect(fitted.lines.slice(0, 4)).toEqual([
            '__TMUXY_WIDGET__:preview',
            '__FILE__:report.html',
            revLine(first),
            dataLine(first),
          ]);
          expect(fitted.lines).toHaveLength(size.rows);
          expect(fitted.cursorRow).toBe(1);
        } finally {
          await preview.stop();
        }
      }),
    30000,
  );

  /**
   * A page's own data file is not looked at when the page opens, and any file
   * can be swapped later. What is not a regular file is never opened: a FIFO
   * would hold the preview until something wrote to it.
   */
  test(
    'a FIFO where the data file should be reads as missing, and the preview goes on',
    () =>
      inFolder(async (dir) => {
        makeFifo(path.join(dir, 'report.data.json'));
        const preview = startPreview(dir, path.join(dir, 'report.html'), '%5');
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          expect(dataLine(first)).toBe('__DATA__:missing');
          const line = JSON.stringify({ still: 'here' });
          preview.type(line);
          const next = await preview.waitForFrame('the frame that shows the line typed', (f) =>
            f.lines.includes(line),
          );
          expect(dataLine(next)).toBe('__DATA__:missing');
        } finally {
          await preview.stop();
        }
      }),
    30000,
  );

  test(
    'a pane resized while it waits is drawn again with the same lines, each on its own row',
    () =>
      inFolder(async (dir) => {
        fs.writeFileSync(path.join(dir, 'report.data.json'), '{"n":1}\n');
        const page = path.join(dir, 'report.html');
        const preview = startPreview(dir, page, '%5', { rows: 24, cols: 100 });
        try {
          const first = await preview.waitForFrame('a first frame', (f) => dataLine(f));
          // Nothing left to look at: it now waits for a line typed.
          await preview.waitUntilNotRead(1500);
          const drawn = preview.frames().length;
          preview.resize({ rows: 24, cols: 60 });
          await waitFor('a frame for the new size', () => preview.frames().length > drawn, {
            saw: preview.said,
          });
          expect(preview.frame().lines).toEqual(first.lines);
        } finally {
          await preview.stop();
        }
      }),
    30000,
  );
});
