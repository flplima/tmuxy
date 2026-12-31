/**
 * Run `tmuxy open <file>` the way a pane runs it, and watch what it does
 * with the file: every frame it draws, and every time it reads the file (it
 * reads through `cksum`, played here by a shim that counts the call and then
 * runs the real one). tmux is the mock.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { MOCKS_DIR, scriptEnv, sealedEnv } = require('./env');
const { startTree } = require('./process-tree');
const { SOCKET_PATH, STATE_DIR, previewLog } = require('./run-listen');
const { waitFor } = require('./wait');

const CLI_PATH = path.resolve(__dirname, '../../../packages/tmuxy-cli/bin/tmuxy-cli');
const REV = '__REV__:';
/** How a frame starts: the screen cleared from its top. */
const CLEAR = '\x1b[H\x1b[2J';
/** How a frame ends: the cursor put on a row, at its first column. */
const PARKED = /\x1b\[(\d+);1H$/;

/** The first `name` on the test's own PATH, by its full path: what a shim of that name runs. */
function theReal(name) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch {
      // not in this directory
    }
  }
  throw new Error(`no ${name} on PATH`);
}

/**
 * @param {string} home - The scratch directory the CLI takes as `HOME`
 * @param {string} file - The document to preview
 * @param {string} pane - The preview's own pane (`TMUX_PANE`)
 * @param {{ rows: number, cols: number }} [size] - The pane's size, when the test is about one
 * @param {string[]} [flags] - Options for `tmuxy open`, before the file
 * @param {string[]} [after] - Options for `tmuxy open`, after the file
 * @param {Record<string, string>} [env] - More of the environment, over the helper's own
 * @returns {{ reads: () => number, tmuxCommands: () => string[], frames: () => Array<{ lines: string[], cursorRow: number }>, lineOf: (prefix: string) => string | undefined, waitForFrame: (what: string, test: (frame: { lines: string[], cursorRow: number }) => boolean) => Promise<{ lines: string[], cursorRow: number }>, type: (line: string) => void, resize: (size: { rows: number, cols: number }) => void, frame: () => { lines: string[], cursorRow: number } | null, received: () => string[], said: () => string, waitForRevisions: (count: number) => Promise<string[]>, waitUntilNotRead: (ms: number) => Promise<void>, stop: () => Promise<void> }}
 */
function startPreview(home, file, pane, size, flags = [], after = [], env = {}) {
  const shims = path.join(home, `shims-${pane.slice(1)}`);
  const reads = path.join(home, `reads-${pane.slice(1)}`);
  const tmuxLog = path.join(home, `tmux-${pane.slice(1)}.log`);
  const ttyName = path.join(home, `tty-${pane.slice(1)}`);
  const words = (list) => list.map((word) => `'${word.replace(/'/g, `'\\''`)}'`).join(' ');
  fs.mkdirSync(shims);
  fs.writeFileSync(
    path.join(shims, 'cksum'),
    `#!/bin/bash\necho >>"$PREVIEW_READS"\nexec '${theReal('cksum')}' "$@"\n`,
    { mode: 0o755 },
  );
  // In a terminal of its own, as in a pane: the preview reads the terminal
  // between two looks at the file. Python's `pty` gives it one the same way
  // on Linux and macOS, whatever this process has for a stdin (`script`
  // would, but the BSD one refuses a stdin that is a socket), and hands on
  // what this process writes to it, as a pane is typed into. The terminal is
  // given the pane's size before the preview starts in it.
  const inTerminal = ['-c', 'import os, pty; pty.spawn(["sh", "-c", os.environ["PREVIEW_RUN"]])'];
  const sized = size ? `stty rows ${size.rows} cols ${size.cols}; ` : '';
  const { child, stop } = startTree(
    'python3',
    inTerminal,
    scriptEnv(home, {
      PATH: `${shims}:${MOCKS_DIR}:${process.env.PATH}`,
      PREVIEW_RUN: `tty >"$PREVIEW_TTY"; ${sized}exec "$PREVIEW_CLI" open ${words(flags)} "$PREVIEW_FILE" ${words(after)}`,
      PREVIEW_CLI: CLI_PATH,
      PREVIEW_FILE: file,
      PREVIEW_READS: reads,
      PREVIEW_TTY: ttyName,
      MOCK_TMUX_LOG: tmuxLog,
      TMUXY_STATE_DIR: path.join(home, STATE_DIR),
      MOCK_TMUX_PANE_PID: String(process.pid),
      MOCK_TMUX_SOCKET_PATH: SOCKET_PATH,
      TMUX_PANE: pane,
      // What the widget hands the pane to on its way out.
      SHELL: theReal('true'),
      ...env,
    }),
    { stdin: 'pipe' },
  );
  let printed = '';
  let complained = '';
  child.stdout.on('data', (chunk) => {
    printed += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    complained += chunk.toString();
  });
  /** What the preview wrote, for a wait that gave up. */
  const said = () =>
    `it printed ${JSON.stringify(printed.slice(-400))}, and on stderr ${JSON.stringify(complained.slice(-400))}`;
  /**
   * Every frame drawn in full: its lines, and the row its cursor is left on
   * (from 1). One still being written is not one yet.
   */
  const frames = () =>
    printed
      .replace(/\r/g, '')
      .split(CLEAR)
      .slice(1)
      .map((frame) => ({ frame, parked: PARKED.exec(frame) }))
      .filter(({ parked }) => parked)
      .map(({ frame, parked }) => ({
        lines: frame.slice(0, parked.index).split('\n'),
        cursorRow: Number(parked[1]),
      }));
  const revisions = () =>
    frames()
      .map(({ lines }) => lines.find((line) => line.startsWith(REV)))
      .filter(Boolean)
      .map((line) => line.slice(REV.length));
  const readCount = () => (fs.existsSync(reads) ? fs.readFileSync(reads, 'utf8').length : 0);
  const log = previewLog(home, pane);
  /** The command every `run-shell` the preview made handed tmux, in order. */
  const tmuxCommands = () =>
    (fs.existsSync(tmuxLog) ? fs.readFileSync(tmuxLog, 'utf8').trim().split('\n') : [])
      .filter(Boolean)
      .map((line) => JSON.parse(line).args)
      .filter((args) => args.includes('run-shell'))
      .map((args) => args[args.indexOf('run-shell') + (args.includes('-t') ? 3 : 1)]);
  /** The line of a frame that starts with `prefix`. */
  const lineOf = (prefix) => (frame) => frame?.lines.find((line) => line.startsWith(prefix));
  return {
    /** What tmux was told through `run-shell`, command by command. */
    tmuxCommands,
    /** Every frame drawn in full. */
    frames,
    /** The last frame's line that starts with `prefix`, when there is one. */
    lineOf: (prefix) => lineOf(prefix)(frames().pop()),
    /** Resolves with the first frame, from the start, that `test` accepts. */
    async waitForFrame(what, test) {
      return waitFor(what, () => frames().find(test), {
        saw: () => `${JSON.stringify(frames().pop())}: ${said()}`,
      });
    },
    /** How many times the file has been read. */
    reads: readCount,
    /** Type `line` into the pane, as the app types what a page emits. */
    type(line) {
      child.stdin.write(`${line}\n`);
    },
    /** Give the pane another size, as tmux does when it is split: the terminal is told, and signals. */
    resize({ rows, cols }) {
      const tty = fs.readFileSync(ttyName, 'utf8').trim();
      const done = spawnSync('sh', ['-c', `stty rows ${rows} cols ${cols} <"$1"`, 'sh', tty], {
        env: sealedEnv(),
        encoding: 'utf8',
      });
      if (done.status !== 0) throw new Error(`stty on ${tty}: ${done.stderr || done.error}`);
    },
    /** The last frame drawn: its lines and its cursor's row; null before the first. */
    frame: () => frames().pop() ?? null,
    /** The lines the preview has kept for `tmuxy pane listen`. */
    received: () =>
      fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').slice(0, -1) : [],
    said,
    /** Resolves with the revisions once `count` were printed, one per change the preview saw. */
    async waitForRevisions(count) {
      await waitFor(`${count} revisions from the preview`, () => revisions().length >= count, {
        saw: () => `${revisions().length}: ${said()}`,
      });
      return revisions();
    },
    /** Resolves once the file has not been read for `ms`: the preview found it still. */
    async waitUntilNotRead(ms) {
      let seen = readCount();
      let since = Date.now();
      await waitFor(
        `${ms}ms without the file being read`,
        () => {
          if (readCount() !== seen) {
            seen = readCount();
            since = Date.now();
          }
          return Date.now() - since >= ms;
        },
        { saw: () => `${seen} reads so far: ${said()}` },
      );
    },
    /**
     * Take the preview's terminal away, and resolve once it and everything it
     * started has exited. The CLI runs in a session of its own on that
     * terminal, and ends on the hang-up, clean-up and all.
     */
    stop,
  };
}

/** Make `file` a FIFO: something that is there, and blocks whoever opens it to read. */
function makeFifo(file) {
  const made = spawnSync('mkfifo', [file], { env: sealedEnv(), encoding: 'utf8' });
  if (made.status !== 0) throw new Error(`mkfifo ${file}: ${made.stderr || made.error}`);
}

module.exports = { startPreview, makeFifo };
