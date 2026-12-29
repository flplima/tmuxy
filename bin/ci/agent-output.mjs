#!/usr/bin/env node
// What a fenced review agent leaves behind, carried out of its reach.
//
//   node agent-output.mjs collect <agent-user> <to-dir> <path>...
//   node agent-output.mjs scan <dir>
//
// `collect` copies each <path> into <to-dir> under its own name. A path whose
// name holds `*` stands for the regular files of its directory that match it.
// Every read runs as <agent-user>, so a link to a file only a privileged user
// can read (another process's environment, a secret) copies nothing the agent
// could not already read; it also opens with O_NOFOLLOW and takes only a
// regular file with one link, so a symlink, a hard link or a FIFO is refused
// outright. Before the agent user exists nothing of the agent's has run, and
// the files are read as the caller. Then the copies are scanned: a file that
// carries something shaped like a credential is deleted, and a `withheld` file
// says so, before anything uploads the directory.
//
// `scan` exits 1 when a file under <dir> carries a credential shape, or a
// `withheld` file is there, and 0 when it is clean; the publishing jobs run it
// again on what they downloaded.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Anthropic keys and OAuth tokens, Google OAuth tokens, API keys and token JSON. */
export const TOKEN_SHAPES =
  /sk-ant-[a-z0-9_-]{8}|ya29\.[a-z0-9._-]{16}|1\/\/[a-z0-9._-]{16}|AIza[0-9a-z_-]{20}|"(?:refresh_token|access_token|id_token)"\s*:/i;
export const WITHHELD = 'withheld';
const MAX_BYTES = 64 * 1024 * 1024;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

// Runs as the agent user, so it is handed to node inline: the agent cannot
// read the caller's checkout. `list <dir> <glob>` prints the names of the
// regular files that match; `read <file> <max>` prints the file.
const READER = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const [mode, target, arg] = process.argv.slice(1);
const fail = (why) => { process.stderr.write(why + '\n'); process.exit(3); };
const dir = mode === 'list' ? target : path.dirname(target);
let real;
try { real = fs.realpathSync(dir); } catch { fail('no directory ' + dir); }
if (real !== path.resolve(dir)) fail(dir + ' goes through a symlink');
if (mode === 'list') {
  const glob = new RegExp('^' + arg.replace(/[.+?^(){}|[\]\\$]/g, '\\$&').replace(/\*/g, '.*') + '$');
  const names = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && glob.test(e.name)).map((e) => e.name).sort();
  process.stdout.write(JSON.stringify(names));
  process.exit(0);
}
const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
let fd;
try { fd = fs.openSync(target, O_RDONLY | O_NOFOLLOW | O_NONBLOCK); } catch (e) { fail(target + ': ' + e.code); }
const st = fs.fstatSync(fd);
if (!st.isFile()) fail(target + ' is not a regular file');
if (st.nlink !== 1) fail(target + ' has ' + st.nlink + ' links');
if (st.size > Number(arg)) fail(target + ' is over ' + arg + ' bytes');
const buf = Buffer.alloc(64 * 1024);
let total = 0;
for (;;) {
  const n = fs.readSync(fd, buf, 0, buf.length, null);
  if (n === 0) break;
  total += n;
  if (total > Number(arg)) fail(target + ' grew past ' + arg + ' bytes');
  fs.writeSync(1, buf, 0, n);
}
`;

function userExists(user) {
  return spawnSync('id', ['-u', user], { stdio: 'ignore' }).status === 0;
}

function asAgent(agent, args) {
  const reader = [process.execPath, '-e', READER, ...args];
  const [cmd, ...rest] = userExists(agent) ? ['sudo', '-n', '-u', agent, '--', ...reader] : reader;
  return spawnSync(cmd, rest, { maxBuffer: MAX_BYTES + 1024 });
}

/** The names a path stands for: itself, or the files its glob matches. */
function namesOf(agent, source) {
  const name = path.basename(source);
  if (!name.includes('*')) return [name];
  const listed = asAgent(agent, ['list', path.dirname(source), name]);
  if (listed.status !== 0) {
    console.log(`::warning::nothing collected from ${source}: ${listed.stderr.toString().trim()}`);
    return [];
  }
  return JSON.parse(listed.stdout.toString());
}

/** True when the file carries a credential shape. */
export function carriesToken(file) {
  return TOKEN_SHAPES.test(fs.readFileSync(file).toString('latin1'));
}

export function collect(agent, toDir, sources) {
  fs.mkdirSync(toDir, { recursive: true });
  const kept = [];
  for (const source of sources) {
    for (const name of namesOf(agent, source)) {
      if (!SAFE_NAME.test(name)) {
        console.log(`::warning::not collected: a file name outside ${SAFE_NAME}`);
        continue;
      }
      const read = asAgent(agent, [
        'read',
        path.join(path.dirname(source), name),
        String(MAX_BYTES),
      ]);
      if (read.status !== 0) {
        const why = read.stderr.toString().trim();
        if (!/ENOENT/.test(why)) console.log(`::warning::not collected: ${why}`);
        continue;
      }
      const dest = path.join(toDir, name);
      fs.writeFileSync(dest, read.stdout, { flag: 'wx', mode: 0o644 });
      kept.push(dest);
    }
  }
  const leaked = kept.filter(carriesToken);
  for (const file of leaked) fs.rmSync(file);
  if (leaked.length > 0) {
    fs.writeFileSync(
      path.join(toDir, WITHHELD),
      `${leaked.map((f) => path.basename(f)).join('\n')}\n`,
    );
    console.log(
      `::error::withheld ${leaked.map((f) => path.basename(f)).join(', ')}: shaped like a credential`,
    );
  }
  return { kept: kept.filter((f) => !leaked.includes(f)), leaked };
}

/** Every file under `dir` that carries a credential shape, or the `withheld` marker. */
export function scan(dir) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  const walk = (at) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name === WITHHELD || (entry.isFile() && carriesToken(file))) found.push(file);
    }
  };
  walk(dir);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'collect' && args.length >= 3) {
    collect(args[0], args[1], args.slice(2));
  } else if (mode === 'scan' && args.length === 1) {
    process.exit(scan(args[0]).length > 0 ? 1 : 0);
  } else {
    console.error('usage: agent-output.mjs collect <agent-user> <to-dir> <path>... | scan <dir>');
    process.exit(2);
  }
}
