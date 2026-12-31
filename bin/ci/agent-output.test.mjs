import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'agent-output.mjs');
const AGENT = userInfo().username;
const GIF = 'GIF89a-frames';

// Stands in for sudo: logs who it was asked to run as, then runs the command
// as the caller, so what the test proves is the reader's own refusals.
const FAKE_SUDO = `#!/usr/bin/env bash
printf '%s\\n' "$*" | head -c 200 >>"$SUDO_LOG"; echo >>"$SUDO_LOG"
while [ "$1" != -- ]; do shift; done
shift
exec "$@"
`;

let root;
let out;
let dest;
let env;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-output-'));
  out = join(root, 'agent-out');
  dest = join(root, 'collected');
  mkdirSync(join(out, 'gifs'), { recursive: true });
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'sudo'), FAKE_SUDO);
  chmodSync(join(root, 'bin', 'sudo'), 0o755);
  writeFileSync(join(root, 'secret-environ'), 'CLAUDE_REVIEW_TOKEN=only-root-reads-this\n');
  env = { PATH: `${join(root, 'bin')}:${process.env.PATH}`, SUDO_LOG: join(root, 'sudo.log') };
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const collect = (...paths) =>
  spawnSync(process.execPath, [SCRIPT, 'collect', AGENT, dest, ...paths], {
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
const scan = (dir) => spawnSync(process.execPath, [SCRIPT, 'scan', dir], { env }).status;
const collected = () => (existsSync(dest) ? readdirSync(dest).sort() : []);

describe('collecting what a fenced agent wrote', () => {
  it('copies a regular review, as the agent user', () => {
    writeFileSync(join(out, 'review.md'), '# Review\nlooks good\n');
    const run = collect(join(out, 'review.md'));
    expect(run.status).toBe(0);
    expect(readFileSync(join(dest, 'review.md'), 'utf8')).toBe('# Review\nlooks good\n');
    expect(readFileSync(env.SUDO_LOG, 'utf8')).toContain(`-n -u ${AGENT} --`);
  });

  it('refuses a review that is a symlink to a file the agent should not reach', () => {
    symlinkSync(join(root, 'secret-environ'), join(out, 'review.md'));
    const run = collect(join(out, 'review.md'));
    expect(run.status).toBe(0);
    expect(collected()).toEqual([]);
    expect(run.stdout).not.toContain('only-root-reads-this');
  });

  it('refuses a review that is a hard link, and a FIFO, without hanging', () => {
    linkSync(join(root, 'secret-environ'), join(out, 'review.md'));
    spawnSync('mkfifo', [join(out, 'gifs', 'pipe.gif')]);
    const run = collect(join(out, 'review.md'), join(out, 'gifs', '*.gif'));
    expect(run.status).toBe(0);
    expect(collected()).toEqual([]);
  });

  it('takes the regular GIFs of a glob and leaves a symlinked one and a symlinked directory', () => {
    writeFileSync(join(out, 'gifs', 'fixed.gif'), GIF);
    symlinkSync(join(root, 'secret-environ'), join(out, 'gifs', 'leak.gif'));
    symlinkSync(root, join(out, 'linked'));
    const run = collect(join(out, 'gifs', '*.gif'), join(out, 'linked', 'secret-environ'));
    expect(run.status).toBe(0);
    expect(collected()).toEqual(['fixed.gif']);
    expect(run.stdout).toContain('goes through a symlink');
  });

  it('withholds a file shaped like a credential before anything can upload it', () => {
    writeFileSync(join(out, 'review.md'), 'see sk-ant-oat01-abcdefghijkl\n');
    writeFileSync(join(out, 'gifs', 'ok.gif'), GIF);
    const run = collect(join(out, 'review.md'), join(out, 'gifs', '*.gif'));
    expect(run.status).toBe(0);
    expect(collected()).toEqual(['ok.gif', 'withheld']);
    expect(run.stdout).toContain('::error::withheld review.md');
    expect(scan(dest)).toBe(1);
  });

  it('says nothing of a file that is not there, and scans a clean directory clean', () => {
    const run = collect(join(out, 'review.md'), join(out, 'gifs', '*.gif'));
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('');
    expect(collected()).toEqual([]);
    expect(scan(dest)).toBe(0);
  });

  it('scans every shape the publishing jobs withhold', () => {
    for (const leak of [
      'sk-ant-api03-abcdefgh',
      'ya29.a0AfH6SMBabcdefghijk',
      '1//0gabcdefghijklmnop',
      'AIzaSyAabcdefghijklmnopqrs',
      '{"refresh_token": "x"}',
    ]) {
      const dir = mkdtempSync(join(root, 'scan-'));
      writeFileSync(join(dir, 'triage.md'), `before ${leak} after`);
      expect(scan(dir), leak).toBe(1);
    }
  });
});
