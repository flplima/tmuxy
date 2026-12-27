const fs = require('fs');
const path = require('path');
const { runCLI } = require('./helpers/run-cli');
const { guestMachine } = require('./helpers/guest-verbs');
const { startPreview } = require('./helpers/run-preview');
const { waitFor } = require('./helpers/wait');

/**
 * `tmuxy open x.csv`: a file type a plugin claims (`[[openers]]`). The real
 * CLI scripts and the real `tmuxy-verbs` (with its native verbs) against the
 * mock tmux, with the fixture plugins `tests/fixtures/plugins/e2e-openers`
 * and `e2e-openers-cards` installed the way `plugin install --path` leaves
 * them. Which plugin opens a type, and what its command makes of the file,
 * are `tmuxy_core::plugins::openers`'s (tested there); here is the command
 * line, the exit codes, the pane options the preview sets, and the data
 * file it makes and removes.
 */

const FIXTURES = path.resolve(__dirname, '../fixtures/plugins');
const TABLES = 'e2e-openers';
const CARDS = 'e2e-openers-cards';
const PANE_ENV = { TMUX_PANE: '%1', MOCK_TMUX_PANE_PID: String(process.pid) };

describe('tmuxy open, on a type a plugin opens', () => {
  let machine;
  let configDir;
  let csv;

  beforeAll(() => {
    machine = guestMachine({ native: true });
    configDir = path.join(machine.home, 'xdg-config', 'tmuxy');
    fs.mkdirSync(configDir, { recursive: true });
    csv = path.join(machine.home, 'rows.csv');
  }, 600_000);

  afterAll(() => machine?.remove());

  /** `plugins.json` as `plugin install --path` leaves it, with `picks` kept. */
  const install = (names, picks = {}) =>
    fs.writeFileSync(
      path.join(configDir, 'plugins.json'),
      JSON.stringify({
        version: 1,
        plugins: names.map((name) => ({ name, path: path.join(FIXTURES, name) })),
        ...(Object.keys(picks).length ? { open_with: picks } : {}),
      }),
    );

  beforeEach(() => {
    fs.writeFileSync(csv, 'a,b\n1,2\n');
    install([]);
  });

  const env = (more = {}) => ({
    HOME: machine.home,
    XDG_CONFIG_HOME: path.join(machine.home, 'xdg-config'),
    TMUXY_STATE_DIR: path.join(machine.home, 'state'),
    ...more,
  });

  /** `tmuxy open <args>` as a script runs it, in a pane, with no terminal. */
  const open = (args, more = {}) =>
    runCLI(['open', ...args], { cli: machine.cli, path: machine.path, env: env(more) });

  /** The preview the CLI draws in `pane`, on the real verbs. */
  const preview = (pane, flags = [], file = csv) =>
    startPreview(
      machine.home,
      file,
      pane,
      undefined,
      flags,
      [],
      env({ TMUXY_SERVER_BIN: machine.verbs, PATH: `${machine.path}:${process.env.PATH}` }),
    );

  /** What a pane option was set to, in order of the commands that set it; null for an unset. */
  const optionValues = (shown, name) =>
    shown
      .tmuxCommands()
      .filter((command) => new RegExp(`${name}( |$)`).test(command))
      .map((command) =>
        command.includes('set-option -p -u')
          ? null
          : new RegExp(`${name} (?:'([^']*)'|(\\S+))`).exec(command).slice(1).find(Boolean),
      );

  const rows = (text) => JSON.parse(text).rows;
  const dataOf = (shown) => optionValues(shown, '@tmuxy-pane-preview-data').find(Boolean);
  const pageOf = (shown) => optionValues(shown, '@tmuxy-pane-preview').find(Boolean);
  const fileLine = (shown) => shown.lineOf('__FILE__:');

  const log = (name) => path.join(machine.home, 'state', 'plugins', `${name}.state`, 'log');

  test('--help names --with and says a plugin can open other types', () => {
    const { stdout, exitCode } = runCLI(['open', '--help'], {
      cli: machine.cli,
      path: machine.path,
    });
    expect(exitCode).toBe(0);
    expect(stdout).toContain('[--with <plugin>] [file]');
    expect(stdout).toMatch(/--with <plugin>\n\s+open a file of another type with this plugin/);
  });

  test('a type no plugin opens is the error of a preview, before tmux is told anything', () => {
    const { stderr, exitCode, tmuxCalls } = open([csv]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`a preview shows .html and .md files: ${csv}`);
    expect(tmuxCalls).toEqual([]);
    install([TABLES]);
    const other = open([path.join(machine.home, 'plan.pdf')]);
    expect(other.exitCode).toBe(1);
  });

  test('--with names a plugin that is not installed, or does not claim the type', () => {
    install([TABLES]);
    const missing = open(['--with', 'nope', csv], PANE_ENV);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain('no plugin named "nope" is installed');
    const json = open(['--json', '--with', 'nope', csv], PANE_ENV);
    expect(JSON.parse(json.stdout)).toMatchObject({ ok: false, code: 1 });
    expect(missing.tmuxCalls).toEqual([]);
  });

  test.each([['--data', 'state.json'], ['--net']])(
    '%s is a usage error with an opener',
    (...flags) => {
      install([TABLES]);
      const { stderr, exitCode, tmuxCalls } = open([...flags, csv], PANE_ENV);
      expect(exitCode).toBe(2);
      expect(stderr).toContain('--data and --net are for a page');
      expect(tmuxCalls).toEqual([]);
    },
  );

  test('two plugins and no terminal is exit 1, naming both and --with', () => {
    install([TABLES, CARDS]);
    const { stderr, exitCode, tmuxCalls } = open([csv], PANE_ENV);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`${TABLES}, ${CARDS}`);
    expect(stderr).toContain('--with');
    expect(tmuxCalls).toEqual([]);
    const json = open(['--json', csv], PANE_ENV);
    expect(json.exitCode).toBe(1);
    expect(JSON.parse(json.stdout).error).toContain(`${TABLES}, ${CARDS}`);
  });

  test('a first run that fails is exit 1 with its stderr, before the pane becomes a preview', () => {
    install([TABLES]);
    fs.writeFileSync(csv, 'fail,x\n');
    const { stderr, exitCode, tmuxCalls } = open([csv], PANE_ENV);
    expect(exitCode).toBe(1);
    expect(stderr).toContain('asked to fail');
    expect(JSON.stringify(tmuxCalls)).not.toContain('@tmuxy-pane-preview');
    const json = open(['--json', csv], PANE_ENV);
    expect(JSON.parse(json.stdout)).toMatchObject({ ok: false, code: 1 });
    expect(JSON.parse(json.stdout).error).toContain('asked to fail');
    expect(fs.readFileSync(log(TABLES), 'utf8')).toContain('failed:');
  });

  test('one plugin opens it: its page, the file as data, the file named in the header, and the data follows the file', async () => {
    install([TABLES]);
    const shown = preview('%5');
    try {
      await shown.waitForFrame('a frame with the data line', (f) => shown.lineOf('__DATA__:'));
      expect(pageOf(shown)).toBe(path.join(FIXTURES, TABLES, 'pages', 'table.html'));
      const data = dataOf(shown);
      expect(data).toContain(path.join('plugins', `${TABLES}.state`, 'openers'));
      expect(rows(fs.readFileSync(data, 'utf8'))).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
      expect(fileLine(shown)).toBe('__FILE__:rows.csv');
      expect(fs.readFileSync(log(TABLES), 'utf8')).toContain('ok');
      // The opened file is in the pane's options, set before the page is,
      // so no reader finds a page without its source.
      const source = optionValues(shown, '@tmuxy-pane-preview-source').find(Boolean);
      expect(source).toBe(fs.realpathSync(csv));
      const setAt = (name) =>
        shown.tmuxCommands().findIndex((c) => new RegExp(`set-option -p -t \\S+ ${name} `).test(c));
      expect(setAt('@tmuxy-pane-preview-source')).toBeLessThan(setAt('@tmuxy-pane-preview'));

      const before = shown.lineOf('__DATA__:');
      const rev = shown.lineOf('__REV__:');
      fs.appendFileSync(csv, '3,4\n');
      await waitFor('the data made again', () => rows(fs.readFileSync(data, 'utf8')).length === 3);
      await waitFor('a new data line', () => shown.lineOf('__DATA__:') !== before);
      expect(shown.lineOf('__REV__:')).toBe(rev);

      // A failure keeps the last value, and the plugin's log has it.
      fs.writeFileSync(csv, 'fail,x\n');
      await waitFor('the failure in the log', () =>
        fs.readFileSync(log(TABLES), 'utf8').includes('asked to fail'),
      );
      expect(rows(fs.readFileSync(data, 'utf8'))).toHaveLength(3);
      fs.writeFileSync(csv, 'z,z\n');
      await waitFor('the data made again after a failure', () =>
        rows(fs.readFileSync(data, 'utf8')).some((row) => row[0] === 'z'),
      );
    } finally {
      await shown.stop();
    }
    const data = dataOf(shown);
    expect(fs.existsSync(path.dirname(data))).toBe(false);
    expect(optionValues(shown, '@tmuxy-pane-preview-data').pop()).toBe(null);
    expect(optionValues(shown, '@tmuxy-pane-preview-source').pop()).toBe(null);
  }, 90000);

  test('a markdown file has no source, and the option is unset where the others are', async () => {
    const notes = path.join(machine.home, 'notes.md');
    fs.writeFileSync(notes, '# Notes\n');
    const shown = preview('%6', [], notes);
    try {
      await shown.waitForFrame('a frame with the file line', () => fileLine(shown));
      expect(optionValues(shown, '@tmuxy-pane-preview-source').filter(Boolean)).toEqual([]);
    } finally {
      await shown.stop();
    }
    expect(optionValues(shown, '@tmuxy-pane-preview-source').pop()).toBe(null);
  }, 90000);

  test('--with picks the plugin this time, and a kept pick decides when nothing else does', async () => {
    install([TABLES, CARDS]);
    const withFlag = preview('%7', ['--with', CARDS]);
    try {
      await withFlag.waitForFrame('a frame with the data line', () => withFlag.lineOf('__DATA__:'));
      expect(pageOf(withFlag)).toBe(path.join(FIXTURES, CARDS, 'pages', 'cards.html'));
    } finally {
      await withFlag.stop();
    }
    expect(
      JSON.parse(fs.readFileSync(path.join(configDir, 'plugins.json'), 'utf8')).open_with,
    ).toBe(undefined);

    install([TABLES, CARDS], { csv: TABLES });
    const kept = preview('%8');
    try {
      await kept.waitForFrame('a frame with the data line', () => kept.lineOf('__DATA__:'));
      expect(pageOf(kept)).toBe(path.join(FIXTURES, TABLES, 'pages', 'table.html'));
    } finally {
      await kept.stop();
    }
  }, 90000);
});
