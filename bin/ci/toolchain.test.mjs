import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Node release is bin/toolchain's: CI asks it through setup-node-rust,
 * `bin/sandbox build` passes it to the image build, and the one copy left — the
 * Dockerfile's default, for a host that builds from devcontainer.json alone
 * — is held to it here.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');
const toolchain = (fact) =>
  execFileSync(path.join(ROOT, 'bin/toolchain'), [fact], { encoding: 'utf8' }).trim();

function filesUnder(dir) {
  return fs
    .readdirSync(path.join(ROOT, dir), { recursive: true })
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => path.join(dir, f));
}

describe('the Node release is written down once', () => {
  it("the devcontainer image's default is bin/toolchain's", () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, '.devcontainer/Dockerfile'), 'utf8');
    expect(/^ARG NODE_VERSION=(\S+)$/m.exec(dockerfile)?.[1]).toBe(toolchain('node-version'));
  });

  it('no workflow or action names a release of its own', () => {
    const named = [...filesUnder('.github/workflows'), ...filesUnder('.github/actions')].filter(
      (file) => /node-version:\s*['"]?\d/.test(fs.readFileSync(path.join(ROOT, file), 'utf8')),
    );
    expect(named).toEqual([]);
  });
});

describe('a downloaded release builds only when its checksum matches', () => {
  /** bin/toolchain with a curl that serves `body` for every download, logging each URL. */
  const withCurl = (body, args) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'toolchain-'));
    try {
      fs.writeFileSync(
        path.join(root, 'curl'),
        `#!/usr/bin/env bash\nwhile [ "$1" != -o ]; do shift; done\nprintf %s '${body}' >"$2"\necho "$3" >>"${root}/urls"\n`,
      );
      fs.chmodSync(path.join(root, 'curl'), 0o755);
      const run = spawnSync(path.join(ROOT, 'bin/toolchain'), args, {
        env: { ...process.env, PATH: `${root}:${process.env.PATH}` },
        encoding: 'utf8',
      });
      const urls = path.join(root, 'urls');
      return {
        ...run,
        urls: fs.existsSync(urls) ? fs.readFileSync(urls, 'utf8') : '',
      };
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };

  it('refuses a tmux tarball that is not the one written down, before configure runs', () => {
    const run = withCurl('tampered', ['build-tmux', toolchain('tmux-version')]);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/FAILED|did NOT match/);
    expect(run.stderr).not.toContain('configure');
  });

  it('refuses a tmux release with no checksum, without downloading it', () => {
    const run = withCurl('anything', ['build-tmux', '9.9z']);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('no sha256');
    expect(run.urls).toBe('');
  });

  it('has a checksum for the pin and every release the nightly matrix builds', () => {
    const matrix = fs.readFileSync(
      path.join(ROOT, '.github/workflows/nightly-tmux-matrix.yml'),
      'utf8',
    );
    const versions = [...matrix.matchAll(/"version": "([^"]+)"/g)].map((m) => m[1]);
    expect(versions).toContain(toolchain('tmux-version'));
    for (const version of versions.filter((v) => v !== 'HEAD')) {
      expect(tmuxSha256(version), version).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('refuses a cargo-binstall release that is not the one written down', () => {
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'binstall-into-'));
    try {
      const run = withCurl('tampered', ['install-cargo-binstall', into]);
      expect(run.status).not.toBe(0);
      expect(run.urls).toMatch(/cargo-binstall\/releases\/download\/v[0-9.]+\//);
      expect(fs.readdirSync(into)).toEqual([]);
    } finally {
      fs.rmSync(into, { recursive: true, force: true });
    }
  });
});

function tmuxSha256(version) {
  return execFileSync(path.join(ROOT, 'bin/toolchain'), ['tmux-sha256', version], {
    encoding: 'utf8',
  }).trim();
}
