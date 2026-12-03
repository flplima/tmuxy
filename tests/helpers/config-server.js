/**
 * A tmuxy server with a config directory of its own.
 *
 * A test of what a user can put in their config dir — a theme, `custom.css`, a
 * `tmuxy.conf` edit — needs a directory it may write to and a server that
 * reads that one, so it gets both on a port of their own, with a data and a
 * state dir of its own beside them: the built-ins it mirrors, the chain it
 * builds and the reload marker `tmuxy config reload` touches are its alone.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { TMUXY_PORT, serverBinary } = require('./config');
const { startExtraServer } = require('./extra-server');
const { TMUXY_CLI, tmuxRunAsOperator } = require('./cli');
const { tmuxEnv } = require('./tmux-socket');

// Clear of the suite's port.
const CONFIG_PORT = parseInt(process.env.TMUXY_CONFIG_PORT || String(TMUXY_PORT + 200), 10);
const CONFIG_URL = `http://localhost:${CONFIG_PORT}`;

/**
 * The scratch root: `$XDG_CONFIG_HOME`, the data dir, the state dir and a
 * `$HOME` (whose `.tmux.conf` is the one `use-tmux-conf` reads) under it.
 */
const ROOT = path.join(os.tmpdir(), `tmuxy-e2e-config-${CONFIG_PORT}`);
const CONFIG_HOME = path.join(ROOT, 'config');
const CONFIG_DIR = path.join(CONFIG_HOME, 'tmuxy');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_DIR = path.join(ROOT, 'state');
const HOME_DIR = path.join(ROOT, 'home');
const env = () =>
  tmuxEnv({ configHome: CONFIG_HOME, data: DATA_DIR, state: STATE_DIR, home: HOME_DIR });

/**
 * Start the server with no config dir at all, a first run; resolves to a
 * function that stops it. By the time it answers, `CONFIG_DIR` holds the
 * starter `tmuxy.conf`, `DATA_DIR` the built-in themes and `STATE_DIR` the
 * chain.
 */
async function startConfigServer() {
  fs.rmSync(ROOT, { recursive: true, force: true });
  return startExtraServer(CONFIG_PORT, [], env());
}

/**
 * The tmuxy CLI against the scratch dirs (`tmuxyCli('ui', 'set', …)`);
 * returns what it printed. Through
 * the suite's environment (`tmuxEnv`) with the server binary named, so it
 * calls the server verbs of the build under test: not of the tmuxy the run
 * was started in, nor whatever it would find in `target/`.
 */
const tmuxyCli = (...args) =>
  execFileSync(TMUXY_CLI, args, {
    env: { ...env(), TMUXY_SERVER_BIN: serverBinary() },
    encoding: 'utf8',
  });

const configCli = (...args) => tmuxyCli('config', ...args);

/** `tmuxy config reload` against the scratch dirs; returns what it printed. */
const reloadConfig = () => configCli('reload');

/** `tmuxy config use-tmux-conf <value>` against the scratch dirs. */
const useTmuxConf = (value) => configCli('use-tmux-conf', value);

/**
 * Unset the options the suite sets from its config: a `@tmuxy-css-*` one and
 * the theme it pins. They are GLOBAL tmux options, and a tmux server a run
 * reused outlives it: left set, they would win over the next run's theme before
 * that run has set anything. An option is the user's to set (`tmuxy run` sets
 * none), so as the operator.
 */
const unsetConfigVariable = () => {
  tmuxRunAsOperator('set-option -gu @tmuxy-css-term-background');
  tmuxRunAsOperator('set-option -gu @tmuxy-theme');
  tmuxRunAsOperator('set-option -gu @tmuxy-e2e-tmux-conf');
  for (const name of iconsSet.splice(0)) tmuxRunAsOperator(`set-option -gu @tmuxy-icon-${name}`);
};

/**
 * Point the panes tmux starts from now on at this server's config and state
 * dirs, and back at the suite's (`toSuite`). The suite's tmux server is
 * shared with the main server, which started it, so a pane inherits the main
 * server's dirs; a lone server's panes have its own. A process a pane runs
 * that reads them (`tmuxy ui panel-run`) needs the scratch server's.
 */
const paneDirs = ({ toSuite = false } = {}) => {
  const dirs = toSuite ? tmuxEnv() : env();
  tmuxRunAsOperator(`set-environment -g XDG_CONFIG_HOME '${dirs.XDG_CONFIG_HOME}'`);
  tmuxRunAsOperator(`set-environment -g TMUXY_STATE_DIR '${dirs.TMUXY_STATE_DIR}'`);
};

/** The processes a test gave an `@tmuxy-icon-*`, for `unsetConfigVariable` to clear. */
const iconsSet = [];
const iconSetFor = (name) => iconsSet.push(name);

module.exports = {
  CONFIG_URL,
  CONFIG_DIR,
  DATA_DIR,
  STATE_DIR,
  HOME_DIR,
  startConfigServer,
  tmuxyCli,
  reloadConfig,
  useTmuxConf,
  unsetConfigVariable,
  iconSetFor,
  paneDirs,
};
