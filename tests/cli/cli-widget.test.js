const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { runWidgetWithPaneGone } = require('./helpers/run-widget');
const { startPreview } = require('./helpers/run-preview');
const { withScratchDir } = require('./helpers/env');
const { waitFor } = require('./helpers/wait');

describe('CLI widget subcommands', () => {
  describe('widget unknown', () => {
    test('errors on unknown widget subcommand', () => {
      const { stderr, exitCode } = runCLI(['widget', 'badcmd']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('Unknown widget command: badcmd');
      expect(stderr).toContain('Usage: tmuxy widget <command>');
    });
  });

  /**
   * A widget whose pane closed under it (its session killed) runs its exit
   * trap with a terminal that no longer takes writes. bash 3.2's `printf`
   * keeps the bytes it could not write, and every `$( … )` after it flushed
   * them into its own result: the title reset ESC ] 2 ; BEL landed inside the
   * run-shell line, cut the command at its `;`, and the line's
   * `echo $? >…status` wrote a file named ESC ] 2 into the pane's directory.
   * Here the reader of the widget's output leaves after the marker, so the
   * trap's writes fail the same way.
   */
  test('a widget whose pane is gone hands tmux a clean line on its way out', async () => {
    const { calls, files } = await runWidgetWithPaneGone('%5');
    // The mock logs an ESC byte as itself.
    expect(calls.some((line) => line.includes('\u001b'))).toBe(false);
    expect(calls.find((line) => line.includes('set-option -p -u'))).toContain(
      "set-option -p -u -t '%5' @tmuxy-pane-widget",
    );
    expect(files).toEqual([]);
  });

  // A preview reads the file it was opened on and nothing else, so what it
  // will not open is refused before any pane option is written.
  describe('preview (tmuxy open)', () => {
    test.each([['open'], ['widget', 'preview']])('%s --help describes the flags', (...cmd) => {
      const { stdout, exitCode, tmuxCalls } = runCLI([...cmd, '--help']);
      expect(exitCode).toBe(0);
      expect(stdout).toContain(
        `Usage: tmuxy ${cmd.join(' ')} [--net] [--no-theme] [--data <file>] [--with <plugin>] [file]`,
      );
      expect(tmuxCalls).toEqual([]);
    });

    test('refuses a file that is not a page or a markdown document', () => {
      const notAPage = path.resolve(__dirname, '../../package.json');
      const { stderr, exitCode, tmuxCalls } = runCLI(['open', notAPage]);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('a preview shows .html and .md files');
      expect(tmuxCalls).toEqual([]);
    });

    test('refuses a file that does not exist', () => {
      const { stderr, exitCode, tmuxCalls } = runCLI(['open', '/no/such/notes.md']);
      expect(exitCode).toBe(1);
      expect(stderr).toContain('not a file: /no/such/notes.md');
      expect(tmuxCalls).toEqual([]);
    });

    test('refuses an unknown option', () => {
      const { stderr, exitCode } = runCLI(['open', '--bogus', 'notes.md']);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('Unknown option: --bogus');
    });

    test('refuses a symlinked markdown or html document', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-open-symlink-'));
      try {
        const target = path.join(dir, 'secret');
        const link = path.join(dir, 'README.md');
        fs.writeFileSync(target, 'secret');
        fs.symlinkSync(target, link);
        const { stderr, exitCode, tmuxCalls } = runCLI(['open', link], {
          env: {
            TMUX_PANE: '%1',
            MOCK_TMUX_PANE_PID: String(process.pid),
          },
        });
        expect(exitCode).toBe(1);
        expect(stderr).toContain('a symlink cannot be previewed');
        expect(tmuxCalls).toEqual([]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    /**
     * A preview polls its file every second. It reads the file (a `cksum`,
     * two processes) only while the file's time, or its folder's, says it
     * may have changed: an open preview nobody edits starts no process. Two
     * previews here, so both kinds of change are waited for at once: a write
     * in place, and a file renamed over the document with a time from the
     * past, which only the folder's time gives away.
     */
    test(
      'a still document is no longer read, and a change to it is still shown',
      () =>
        withScratchDir('tmuxy-preview-still-', async (home) => {
          const written = path.join(home, 'written', 'notes.md');
          const replaced = path.join(home, 'replaced', 'notes.md');
          for (const doc of [written, replaced]) {
            fs.mkdirSync(path.dirname(doc));
            fs.writeFileSync(doc, '# one\n');
          }
          const previews = [startPreview(home, written, '%5'), startPreview(home, replaced, '%6')];
          try {
            const first = await Promise.all(previews.map((p) => p.waitForRevisions(1)));
            await Promise.all(previews.map((p) => p.waitUntilNotRead(2500)));

            fs.writeFileSync(written, '# two\n');
            const older = path.join(home, 'replaced', 'older.md');
            fs.writeFileSync(older, '# three\n');
            fs.utimesSync(older, new Date(0), new Date(0));
            fs.renameSync(older, replaced);

            const second = await Promise.all(previews.map((p) => p.waitForRevisions(2)));
            expect(second[0][1]).not.toBe(first[0][0]);
            expect(second[1][1]).not.toBe(first[1][0]);
          } finally {
            await Promise.all(previews.map((p) => p.stop()));
          }
        }),
      60000,
    );

    /**
     * The app draws a preview only while the widget's marker is on the
     * pane's screen, and reads the file's revision off that screen. A frame
     * taller than its pane scrolls both away, and the pane turns back into
     * terminal text. So a frame fits its pane, whatever the page sends: a
     * pane too short for every line shows the newest, a line too long is cut
     * to a row, and text a row cannot be sure to hold (two columns to a
     * character) is shown as `?`. Rows are counted as the terminal lays the
     * frame out: a line wider than the pane takes the rows it wraps onto.
     * The cursor is left on the widget's marker, so a pane made shorter
     * loses the lines under it and keeps the marker. The listener's log has
     * every line whole all the same.
     */
    test.each([
      ['short', { rows: 6, cols: 60 }],
      ['narrow', { rows: 9, cols: 14 }],
      ['only as tall as the marker lines', { rows: 4, cols: 60 }],
    ])(
      'a preview in a pane that is %s draws a frame that fits it, however many lines it receives',
      (_, size) =>
        withScratchDir('tmuxy-preview-fits-', async (home) => {
          const page = path.join(home, 'page.html');
          fs.writeFileSync(page, '<!doctype html><title>Page</title>\n');
          const sent = Array.from({ length: 12 }, (__, n) => {
            const text = n % 3 === 1 ? '日本語のテキスト'.repeat(10) : 'plain '.repeat(n * 4);
            return JSON.stringify({ n, text });
          });
          const asShown = (line) =>
            Buffer.from(line)
              .subarray(0, size.cols)
              .toString('latin1')
              .replace(/[^ -~]/g, '?');
          const rowsOf = (lines) =>
            lines.reduce((rows, line) => rows + Math.ceil(Buffer.byteLength(line) / size.cols), 0);

          const preview = startPreview(home, page, '%5', size);
          try {
            const [rev] = await preview.waitForRevisions(1);
            // A page's own data file, which is not there, is on the frame's last line.
            const header = [
              '__TMUXY_WIDGET__:preview',
              '__FILE__:page.html',
              `__REV__:${rev}`,
              '__DATA__:missing',
            ];
            const room = Math.max(0, size.rows - rowsOf(header));
            const newest = sent.slice(sent.length - room).map(asShown);
            const fitted = { lines: [...header, ...newest], cursorRow: rowsOf(header.slice(0, 1)) };
            for (const line of sent) preview.type(line);
            await waitFor(
              'the frame that shows the last line received',
              () =>
                preview.received().length === sent.length &&
                JSON.stringify(preview.frame()) === JSON.stringify(fitted),
              { saw: () => `${JSON.stringify(preview.frame())}: ${preview.said()}` },
            );
            expect(rowsOf(fitted.lines)).toBe(size.rows);
            expect(preview.received()).toEqual(sent);
          } finally {
            await preview.stop();
          }
        }),
      30000,
    );

    /**
     * With no room for a row each, the file's name goes first, then the rest
     * shares a row; the last to go is all but the marker, which is what the
     * app knows the preview by. Never the other way round: what is left
     * without the marker is drawn as terminal text.
     */
    test.each([
      ['a row short', { rows: 3, cols: 60 }, [], 'rows'],
      [
        'a row short, with the page in its own colours',
        { rows: 3, cols: 80 },
        ['--no-theme'],
        'one row',
      ],
      ['two rows tall', { rows: 2, cols: 60 }, [], 'one row'],
      ['narrow and short', { rows: 5, cols: 18 }, [], 'rows'],
      ['one row tall', { rows: 1, cols: 60 }, [], 'marker'],
    ])(
      'a preview in a pane that is %s keeps its marker on the screen',
      (_, size, flags, kept) =>
        withScratchDir('tmuxy-preview-short-', async (home) => {
          const page = path.join(home, 'page.html');
          fs.writeFileSync(page, '<!doctype html><title>Page</title>\n');
          const marker = '__TMUXY_WIDGET__:preview';
          const preview = startPreview(home, page, '%5', size, flags);
          try {
            const frame = await preview.waitForFrame('a frame', () => true);
            const rest = frame.lines.slice(1).map((line) => line.replace(/\d+-\d+/, '<rev>'));
            expect(frame.lines[0]).toBe(marker);
            expect(rest).toEqual(
              {
                rows: ['__REV__:<rev>', '__DATA__:missing'],
                'one row': [
                  [
                    '__REV__:<rev>',
                    '__DATA__:missing',
                    ...(flags.length ? ['__NO_THEME__'] : []),
                  ].join(' '),
                ],
                marker: [],
              }[kept],
            );
            const rows = frame.lines.reduce((n, line) => n + Math.ceil(line.length / size.cols), 0);
            expect(rows).toBeLessThanOrEqual(size.rows);
            expect(frame.cursorRow).toBe(Math.ceil(marker.length / size.cols));
          } finally {
            await preview.stop();
          }
        }),
      30000,
    );

    test('refuses a spoofed TMUX_PANE whose process is not an ancestor of the caller', () => {
      const doc = path.resolve(__dirname, '../../README.md');
      const { stderr, exitCode, tmuxCalls } = runCLI(['open', '--net', doc], {
        env: { TMUX_PANE: '%1', MOCK_TMUX_PANE_PID: '999999' },
      });
      expect(exitCode).toBe(1);
      expect(stderr).toContain('cannot open a preview on another pane (%1)');
      // The pane's id first, so a gone pane cannot answer for another one.
      expect(tmuxCalls).toEqual([
        { args: ['display-message', '-p', '-t', '%1', '#{pane_id}\t#{pane_pid}'] },
      ]);
    });
  });
});
