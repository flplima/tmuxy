/**
 * What the desktop app's own log and tmux's client list say about a window's
 * control client: whether it kept the client it had.
 */

const fs = require('fs');
const path = require('path');
const { stateDir, tmuxExec } = require('../../helpers/tmux-socket');

const appLog = () => path.join(stateDir(), 'tmuxy.log');

/** How far the app's log runs now, for `controlModeExitsSince`. */
function appLogLength() {
  try {
    return fs.statSync(appLog()).size;
  } catch {
    return 0;
  }
}

/**
 * The app's log lines since `from` (all of it after a rotation) that say the
 * control-mode connection on `session` ended: a window losing its client, as
 * the app saw it.
 */
function controlModeExitsSince(from, session) {
  let log = '';
  try {
    const all = fs.readFileSync(appLog());
    log = (all.length >= from ? all.subarray(from) : all).toString('utf8');
  } catch {
    return [];
  }
  // The log may carry the terminal's colour codes around a field.
  const plain = log
    .split('\x1b')
    .map((part, i) => (i === 0 ? part : part.replace(/^\[[0-9;]*m/, '')))
    .join('');
  return plain
    .split('\n')
    .filter((line) => line.includes('Control mode exited') && line.endsWith(`session=${session}`));
}

/** The session of every client on the server. */
function clientSessions() {
  return tmuxExec("list-clients -F '#{client_session}'")
    .split('\n')
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
}

/** The `pid tty` of the control client attached to `session`, if any. */
function clientOf(session) {
  return tmuxExec("list-clients -F '#{client_pid} #{client_tty} #{client_session}'")
    .split('\n')
    .map((row) => row.trim().split(' '))
    .find((row) => row[2] === session)
    ?.slice(0, 2)
    .join(' ');
}

module.exports = { appLogLength, controlModeExitsSince, clientOf, clientSessions };
