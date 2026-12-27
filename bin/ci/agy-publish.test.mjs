import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'agy-publish');
const ISSUE_TITLE = 'Nightly tmux version matrix is failing';
const VALID_GIF = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.alloc(32, 0x2a)]);

const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const statePath = process.env.FAKE_GH_STATE;
const state = fs.existsSync(statePath)
  ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
  : { issues: [], prComments: [] };
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));

const args = process.argv.slice(2);
const flag = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};
const readBody = () => {
  if (flag('--body') !== undefined) return flag('--body');
  if (flag('--body-file') === '-') return fs.readFileSync(0, 'utf8');
  if (flag('--body-file')) return fs.readFileSync(flag('--body-file'), 'utf8');
  return '';
};

if (args[0] === 'issue' && args[1] === 'list') {
  const open = state.issues.filter((i) => i.state === 'open');
  const expr = flag('--jq') || '.';
  const out = execFileSync('jq', ['-r', expr], {
    input: JSON.stringify(open),
    encoding: 'utf8',
    env: process.env,
  });
  process.stdout.write(out);
  process.exit(0);
}

if (args[0] === 'issue' && args[1] === 'comment') {
  const num = Number(args[2]);
  const issue = state.issues.find((i) => i.number === num);
  if (!issue) {
    console.error('unknown issue', num);
    process.exit(1);
  }
  issue.comments.push({ body: readBody(), repo: flag('--repo') });
  save();
  process.exit(0);
}

if (args[0] === 'pr' && args[1] === 'comment') {
  state.prComments.push({
    pr: Number(args[2]),
    repo: flag('--repo'),
    body: readBody(),
  });
  save();
  process.exit(0);
}

console.error('unexpected gh invocation:', args);
process.exit(1);
`;

function createHarness(initialState = { issues: [], prComments: [] }) {
  const root = mkdtempSync(join(tmpdir(), 'agy-publish-'));
  const binDir = join(root, 'bin');
  const outDir = join(root, 'out');
  const bareRepo = join(root, 'remote.git');
  const statePath = join(root, 'gh-state.json');

  mkdirSync(binDir);
  mkdirSync(outDir);
  writeFileSync(join(binDir, 'gh'), FAKE_GH);
  chmodSync(join(binDir, 'gh'), 0o755);
  writeFileSync(statePath, JSON.stringify(initialState, null, 2));
  execFileSync('git', ['init', '--bare', '-q', bareRepo]);

  const cleanGitEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  );

  const run = (args, extraEnv = {}) =>
    spawnSync(SCRIPT, args, {
      encoding: 'utf8',
      env: {
        ...cleanGitEnv,
        PATH: `${binDir}:${process.env.PATH}`,
        FAKE_GH_STATE: statePath,
        GH_TOKEN: 'ghs_test_dummy_token',
        GITHUB_REPOSITORY: 'flplima/tmuxy',
        GITHUB_RUN_ID: '998877',
        AGY_GIT_REMOTE_URL: `file://${bareRepo}`,
        ...extraEnv,
      },
    });

  const readState = () => JSON.parse(readFileSync(statePath, 'utf8'));
  const cleanup = () => rmSync(root, { recursive: true, force: true });

  return { root, outDir, bareRepo, run, readState, cleanup };
}

describe('bin/ci/agy-publish credential leak scanner and size caps', () => {
  const leakSamples = [
    ['Google OAuth access token', 'token=ya29.a0AfB_byC1234567890abcdef'],
    ['Google OAuth refresh token', 'refresh=1//0gABCDEF1234567890_-xyz'],
    ['Google API key', 'key=AIzaSyA1234567890abcdefghijk'],
    ['OAuth JSON refresh_token field', '{"refresh_token": "secret"}'],
    ['OAuth JSON access_token field', '{"access_token" : "secret"}'],
    ['OAuth JSON id_token field', '{ "id_token": "eyJhbGciOi..." }'],
    ['Anthropic token', 'Authorization: Bearer sk-ant-api03-12345678'],
  ];

  it.each(leakSamples)('blocks nightly publishing when any file contains a %s', (_label, leak) => {
    const h = createHarness({
      issues: [{ number: 42, state: 'open', title: ISSUE_TITLE, comments: [] }],
      prComments: [],
    });
    try {
      writeFileSync(join(h.outDir, 'triage.md'), '# Clean report\nAll good.\n');
      writeFileSync(join(h.outDir, 'fuzz.patch'), `+ // accidental ${leak}\n`);

      const res = h.run(['nightly', h.outDir, ISSUE_TITLE, 'https://example.test/runs/1']);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('withheld nightly triage output');
      expect(h.readState().issues[0].comments).toHaveLength(0);
    } finally {
      h.cleanup();
    }
  });

  it('withholds review publishing on leak and posts only a generic notice without leaked text', () => {
    const h = createHarness();
    try {
      const secret = 'ya29.a0AfB_byC999888777666555444';
      writeFileSync(join(h.outDir, 'review.md'), `Leaked ${secret} inside review`);

      const res = h.run(['review', h.outDir, '123']);
      expect(res.status).toBe(1);
      const comments = h.readState().prComments;
      expect(comments).toHaveLength(1);
      expect(comments[0].pr).toBe(123);
      expect(comments[0].body).toContain('withheld');
      expect(comments[0].body).not.toContain(secret);
    } finally {
      h.cleanup();
    }
  });

  it('enforces the 60,000-byte report cap on both nightly and review reports', () => {
    const h = createHarness({
      issues: [{ number: 7, state: 'open', title: ISSUE_TITLE, comments: [] }],
      prComments: [],
    });
    try {
      const oversized = 'x'.repeat(60001);
      writeFileSync(join(h.outDir, 'triage.md'), oversized);
      const nightlyRes = h.run(['nightly', h.outDir, ISSUE_TITLE, 'https://example.test/runs/5']);
      expect(nightlyRes.status).toBe(1);
      expect(nightlyRes.stderr).toContain('exceeding 60000 limit');
      expect(h.readState().issues[0].comments).toHaveLength(0);

      writeFileSync(join(h.outDir, 'review.md'), oversized);
      const reviewRes = h.run(['review', h.outDir, '55']);
      expect(reviewRes.status).toBe(1);
      expect(h.readState().prComments[0].body).toContain('exceeded 60000 bytes');
    } finally {
      h.cleanup();
    }
  });
});

describe('bin/ci/agy-publish nightly flow', () => {
  it('exits 0 without commenting when no open ci-nightly issue matches the exact title', () => {
    const h = createHarness({
      issues: [
        {
          number: 10,
          state: 'open',
          title: 'Nightly tmux version matrix is failing extra suffix',
          comments: [],
        },
        { number: 11, state: 'closed', title: ISSUE_TITLE, comments: [] },
      ],
      prComments: [],
    });
    try {
      writeFileSync(join(h.outDir, 'triage.md'), '## Root cause\nTransient timeout.\n');
      const res = h.run(['nightly', h.outDir, ISSUE_TITLE, 'https://example.test/runs/77']);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('writing triage to job summary');
      expect(h.readState().issues[0].comments).toHaveLength(0);
    } finally {
      h.cleanup();
    }
  });

  it('comments triage.md with the triaged run URL header on the exact open issue', () => {
    const h = createHarness({
      issues: [
        {
          number: 10,
          state: 'open',
          title: `${ISSUE_TITLE} (old)`,
          comments: [],
        },
        {
          number: 24,
          state: 'open',
          title: ISSUE_TITLE,
          comments: [],
        },
      ],
      prComments: [],
    });
    try {
      writeFileSync(
        join(h.outDir, 'triage.md'),
        '## Suspected commit\n`abc1234` changed control-mode framing.\n',
      );
      const res = h.run([
        'nightly',
        h.outDir,
        ISSUE_TITLE,
        'https://github.com/flplima/tmuxy/actions/runs/555',
      ]);
      expect(res.status).toBe(0);
      const state = h.readState();
      expect(state.issues[0].comments).toHaveLength(0);
      expect(state.issues[1].comments).toHaveLength(1);
      expect(state.issues[1].comments[0].body).toContain(
        'Triaged run: https://github.com/flplima/tmuxy/actions/runs/555',
      );
      expect(state.issues[1].comments[0].body).toContain('## Suspected commit');
    } finally {
      h.cleanup();
    }
  });
});

describe('bin/ci/agy-publish review flow', () => {
  it('pushes up to 4 valid GIFs to pr-assets/agy-review-<pr>, rewrites links, and replaces dropped refs', () => {
    const h = createHarness();
    try {
      const gifsDir = join(h.outDir, 'gifs');
      mkdirSync(gifsDir);

      // 4 valid GIFs (alphabetical: a-one.gif, b-two.gif, c-three.gif, d-four.gif)
      for (const name of ['a-one.gif', 'b-two.gif', 'c-three.gif', 'd-four.gif']) {
        writeFileSync(join(gifsDir, name), VALID_GIF);
      }
      // 5th valid GIF (dropped due to max 4 cap)
      writeFileSync(join(gifsDir, 'e-five.gif'), VALID_GIF);
      // Invalid magic bytes
      writeFileSync(join(gifsDir, 'bad-magic.gif'), Buffer.from('PNG123456789'));
      // Invalid uppercase filename
      writeFileSync(join(gifsDir, 'BadName.gif'), VALID_GIF);

      writeFileSync(
        join(h.outDir, 'review.md'),
        [
          '# Stack review',
          '![split pane works](gif:a-one.gif)',
          '![fifth clip](gif:e-five.gif)',
          '![bad clip](gif:bad-magic.gif)',
          '![missing clip](gif:never-recorded.gif)',
        ].join('\n'),
      );

      const res = h.run(['review', h.outDir, '321']);
      expect(res.status).toBe(0);

      const branchSha = execFileSync(
        'git',
        ['--git-dir', h.bareRepo, 'rev-parse', 'refs/heads/pr-assets/agy-review-321'],
        { encoding: 'utf8' },
      ).trim();
      expect(branchSha).toMatch(/^[0-9a-f]{40}$/);

      const treeFiles = execFileSync(
        'git',
        ['--git-dir', h.bareRepo, 'ls-tree', '--name-only', '-r', branchSha],
        { encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .sort();
      expect(treeFiles).toEqual([
        '998877/a-one.gif',
        '998877/b-two.gif',
        '998877/c-three.gif',
        '998877/d-four.gif',
      ]);

      const comments = h.readState().prComments;
      expect(comments).toHaveLength(1);
      expect(comments[0].pr).toBe(321);
      expect(comments[0].body).toContain(
        `![split pane works](https://github.com/flplima/tmuxy/blob/${branchSha}/998877/a-one.gif?raw=true)`,
      );
      expect(comments[0].body).toContain('_(GIF not published: fifth clip)_');
      expect(comments[0].body).toContain('_(GIF not published: bad clip)_');
      expect(comments[0].body).toContain('_(GIF not published: missing clip)_');
      expect(comments[0].body).not.toContain('(gif:');
    } finally {
      h.cleanup();
    }
  });
});
