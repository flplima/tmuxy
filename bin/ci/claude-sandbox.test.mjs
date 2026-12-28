import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SANDBOX = join(dirname(fileURLToPath(import.meta.url)), 'claude-sandbox');

describe('claude-sandbox proxy', () => {
  it('hands the token to the proxy on stdin, and leaves it out of the environment the proxy keeps', async () => {
    const root = mkdtempSync(join(tmpdir(), 'claude-sandbox-'));
    try {
      const bin = join(root, 'bin');
      mkdirSync(bin);
      const fake = (name, body) => {
        writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
        chmodSync(join(bin, name), 0o755);
      };
      // The proxy as a process that records what it was started with.
      fake('node', `env >"${root}/environ"; cat >"${root}/stdin"; : >"${root}/done"`);
      fake('curl', 'exit 0');
      const token = 'sk-ant-oat01-not-a-real-token';
      const run = spawnSync('bash', [SANDBOX, 'proxy'], {
        env: {
          PATH: `${bin}:${process.env.PATH}`,
          HOME: root,
          CLAUDE_PROXY_LOG: join(root, 'proxy.log'),
          CLAUDE_REVIEW_TOKEN: token,
        },
        encoding: 'utf8',
      });
      expect(run.status, run.stderr).toBe(0);
      // The proxy runs in the background: wait for it to have read its stdin.
      while (!existsSync(join(root, 'done'))) await new Promise((r) => setTimeout(r, 20));
      expect(readFileSync(join(root, 'stdin'), 'utf8')).toBe(token);
      expect(readFileSync(join(root, 'environ'), 'utf8')).not.toContain(token);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
