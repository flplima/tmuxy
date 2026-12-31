import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SANDBOX = join(dirname(fileURLToPath(import.meta.url)), 'agy-sandbox');
const READY = '/tmp/agy-agent-run/qa-browsers-ready';

let root;
let env;

const fake = (dir, name, body) => {
  writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(dir, name), 0o755);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agy-sandbox-'));
  const bin = join(root, 'bin');
  // The agent's PATH is built from node's directory, so the fakes the agent
  // runs live beside a node.
  const nodeBin = join(root, 'node-bin');
  mkdirSync(bin);
  mkdirSync(nodeBin);
  symlinkSync(process.execPath, join(nodeBin, 'node'));
  // sudo as the caller: its options, and the `--` that may end them, dropped.
  fake(
    bin,
    'sudo',
    'case " $* " in *" -- "*) while [ "$1" != -- ]; do shift; done; shift ;;\n*) while [ "${1#-}" != "$1" ]; do shift; done ;; esac\nexec "$@"',
  );
  // Records how it was asked to fence the command, then runs it unfenced.
  fake(
    nodeBin,
    'bwrap',
    `printf '%s\\n' "$$" >>"${root}/bwrap.pids"\nprintf '%s ' "$@" >>"${root}/bwrap.log"; echo >>"${root}/bwrap.log"\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"`,
  );
  fake(
    nodeBin,
    'agent-browser',
    `echo "$*" >>"${root}/browser.log"\n[ "$4" != http://fails.test ]`,
  );
  env = { PATH: `${bin}:${nodeBin}:${process.env.PATH}` };
  mkdirSync('/tmp/agy-agent-run', { recursive: true });
});

afterEach(() => {
  const pids = join(root, 'bwrap.pids');
  if (existsSync(pids)) {
    for (const pid of readFileSync(pids, 'utf8').trim().split('\n')) {
      try {
        process.kill(Number(pid));
      } catch {
        // Already gone.
      }
    }
  }
  rmSync(READY, { force: true });
  rmSync('/tmp/agy-qa-browsers.log', { force: true });
  rmSync(root, { recursive: true, force: true });
});

const sandbox = (...args) =>
  spawnSync('bash', [SANDBOX, ...args], { env, encoding: 'utf8', timeout: 20000 });

describe('agy-sandbox qa', () => {
  it("hides the agent's home and every process outside from what it starts", () => {
    const run = sandbox('qa', 'true');
    expect(run.status, run.stderr).toBe(0);
    const argv = readFileSync(join(root, 'bwrap.log'), 'utf8').trim();
    const [fence] = argv.split(' -- ');
    expect(fence).toContain('--tmpfs /home/agy-agent');
    expect(fence).toContain('--unshare-pid --proc /proc');
    expect(argv.endsWith('-- true')).toBe(true);
  });

  it('opens every browser session in one namespace and returns once they all answer', () => {
    const run = sandbox('browsers', 'qa-web=http://localhost:9000', 'qa-sb=http://localhost:6006');
    expect(run.status, run.stderr).toBe(0);
    expect(readFileSync(join(root, 'browser.log'), 'utf8')).toBe(
      '--session qa-web open http://localhost:9000\n--session qa-sb open http://localhost:6006\n',
    );
    expect(readFileSync(join(root, 'bwrap.log'), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('fails, rather than waiting forever, when a session does not open', () => {
    const run = sandbox('browsers', 'qa-web=http://fails.test');
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('a browser session did not open');
  });
});
