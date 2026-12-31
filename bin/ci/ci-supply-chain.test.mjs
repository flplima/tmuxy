import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkWorkflowPins,
  floatingRunners,
  imagelessKeys,
  installScripts,
  unpinned,
  workflowFiles,
} from './workflow-pins.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const SHA = 'a'.repeat(40);

describe('every action and install a workflow runs is pinned', () => {
  it('holds for every workflow and composite action in the repository', () => {
    const problems = workflowFiles(ROOT).flatMap((file) =>
      unpinned(read(file)).map(([line, problem]) => `${file}:${line}: ${problem}`),
    );
    expect(problems).toEqual([]);
  });

  it('flags a tag, a branch and an unversioned cargo install, and passes a sha and a locked version', () => {
    const flagged = unpinned(
      [
        '      - uses: swatinem/rust-cache@v2',
        '      - uses: dtolnay/rust-toolchain@stable',
        '        run: cargo install tauri-webdriver',
        '        run: cargo install tauri-webdriver --version 0.2.0',
      ].join('\n'),
    ).map(([line]) => line);
    expect(flagged).toEqual([1, 2, 3, 4]);

    expect(
      unpinned(
        [
          `      - uses: actions/checkout@${SHA} # v7`,
          '      - uses: ./.github/actions/install-tmux',
          '      # `cargo install x` in a comment is prose',
          '        run: cargo install tauri-webdriver --version 0.2.0 --locked',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

describe('every tool an install script fetches is pinned', () => {
  it('holds for bin/install-dev-tools, bin/toolchain and every review fence', () => {
    const scripts = installScripts(ROOT);
    expect(scripts).toEqual(expect.arrayContaining(['bin/install-dev-tools', 'bin/toolchain']));
    expect(scripts).toEqual(
      expect.arrayContaining(['bin/ci/claude-sandbox', 'bin/ci/agy-sandbox']),
    );
    const problems = scripts.flatMap((file) =>
      unpinned(read(file)).map(([line, problem]) => `${file}:${line}: ${problem}`),
    );
    expect(problems).toEqual([]);
  });

  it('flags a loose binstall, a global npm package without a version and a download piped on', () => {
    const flagged = unpinned(
      [
        'cargo binstall --no-confirm cargo-watch',
        'npm install -g agent-browser',
        'npm i --global left-pad@1.3.0 agent-browser',
        'curl -fsSL https://example.test/install.sh | bash',
        'curl -fsSL https://example.test/tmux.tar.gz |',
        '  tar xz -C "$work"',
        'curl -fsSL https://example.test/install.sh \\',
        '  | sudo sh -s -- 1.2.3',
      ].join('\n'),
    ).map(([line]) => line);
    expect(flagged).toEqual([1, 2, 3, 4, 5, 7]);

    expect(
      unpinned(
        [
          'cargo binstall --no-confirm "$crate" --version "$version" --locked',
          'npm install -g "agent-browser@$agent_browser" @scope/tool@2.0.0',
          'npm install --save-dev vitest',
          'curl -fsSL -o "$work/tmux.tar.gz" "$url"',
          'echo "$sum  $work/tmux.tar.gz" | sha256sum -c --quiet',
          '# curl https://example.test | bash, in a comment, is prose',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

describe('the runner a workflow builds on', () => {
  it('holds for every workflow and composite action in the repository', () => {
    const errors = [];
    checkWorkflowPins(ROOT, (error) => errors.push(error));
    expect(errors).toEqual([]);
  });

  it('flags a moving image label, in runs-on or a matrix, and passes a release or a comment', () => {
    const flagged = floatingRunners(
      [
        '    runs-on: ubuntu-latest',
        '            os: macos-latest # the Mac',
        '    runs-on: ubuntu-26.04 # not ubuntu-latest',
        '    # windows-latest',
        '        run: gh release edit "$TAG" --latest',
      ].join('\n'),
    ).map(([line]) => line);
    expect(flagged).toEqual([1, 2]);
  });

  const image = ['    - uses: ./.github/actions/runner-image', '      id: image'];
  const cache = (...withLines) => [
    `    - uses: actions/cache@${SHA}`,
    '      with:',
    ...withLines.map((line) => `        ${line}`),
  ];
  const flaggedKeys = (...lines) => imagelessKeys(lines.join('\n')).map(([line]) => line);

  it('flags a cache key, a restore key and a rust cache that do not name the image', () => {
    expect(flaggedKeys(...cache('key: ${{ runner.os }}-x'))).toEqual([3]);
    expect(
      flaggedKeys(
        ...image,
        ...cache(
          'key: ${{ steps.image.outputs.id }}-x',
          'restore-keys: |',
          '  ${{ steps.image.outputs.id }}-',
          '  ${{ runner.os }}-',
        ),
      ),
    ).toEqual([8]);
    expect(flaggedKeys(`    - uses: swatinem/rust-cache@${SHA}`)).toEqual([1]);
  });

  it('wants the step the key reads, and passes a key that has it', () => {
    const keyed = cache('key: ${{ steps.image.outputs.id }}-x');
    expect(flaggedKeys(...keyed)).toEqual([3]);
    expect(flaggedKeys(...image, ...keyed)).toEqual([]);
  });

  it('counts the data caches it lets through', () => {
    const exempt = {};
    imagelessKeys(cache('key: ${{ runner.os }}-nightly-ledger-1').join('\n'), exempt);
    expect(exempt).toEqual({ '-nightly-ledger-': 1 });
  });
});

describe('the release build keeps its credentials to the steps that sign', () => {
  const workflow = read('.github/workflows/build-app.yml');
  const job = workflow.slice(
    workflow.indexOf('\n  build:\n'),
    workflow.indexOf('\n  upgrade-path:\n'),
  );
  // A step of the job starts at a six-space `- `.
  const [header, ...steps] = job.split(/\n(?= {6}- )/);
  const name = (step) => /name: (.+)/.exec(step)?.[1] ?? step.split('\n')[0].trim();
  const handsOut = (text) => /secrets\.APPLE_\w+\s*(?:\|\||\}\})/.test(text);

  it('grants a read-only token unless a job asks for more', () => {
    expect(workflow).toMatch(/^permissions:\n(?:#.*\n)*\s+contents: read$/m);
  });

  it('puts no signing secret on the job, only on the steps that stage, sign and notarize', () => {
    expect(handsOut(header)).toBe(false);
    expect(steps.filter(handsOut).map(name)).toEqual([
      'Stage the notarization key (macOS)',
      'Build Tauri app',
      'Notarize and staple the DMG itself (macOS)',
    ]);
  });

  it('deletes the notarization key after notarizing and before installing the smoke-test driver', () => {
    const at = (title) => steps.findIndex((step) => name(step) === title);
    const deleted = at('Delete the notarization key (macOS)');
    expect(deleted).toBeGreaterThan(at('Notarize and staple the DMG itself (macOS)'));
    expect(deleted).toBeLessThan(at('Install smoke test deps (macOS)'));
    expect(steps[deleted]).toMatch(/if: always\(\)/);
    expect(steps[deleted]).toContain('rm -rf "$HOME/private_keys"');
  });
});

describe('Dependabot action bumps', () => {
  it('wait a week, and come apart into GitHub-owned and third-party PRs', () => {
    const actions = read('.github/dependabot.yml').split('package-ecosystem: github-actions')[1];
    expect(actions).toMatch(/cooldown:\n\s+default-days: 7/);
    expect(actions).toMatch(/patterns: \["actions\/\*"\]/);
    expect(actions).toMatch(/exclude-patterns: \["actions\/\*"\]/);
  });
});

describe('the Claude review workflow runs on a trusted comment only', () => {
  const workflow = read('.github/workflows/claude-review.yml');

  it('starts only when flplima or laika-assistant comments `@claude review`', () => {
    expect(workflow).not.toMatch(/^ {2}pull_request:/m);
    expect(workflow).not.toMatch(/^ {2}pull_request_target:/m);
    expect(workflow).toContain(
      `contains(fromJSON('["flplima", "laika-assistant"]'), github.actor) &&`,
    );
    expect(workflow).toContain("trigger_phrase: '@claude review'");
    expect(workflow).not.toContain('allowed_bots:');
    expect(workflow).not.toContain('allowed_non_write_users:');
    expect(workflow).not.toContain('restrict_untrusted_prs:');
  });

  it('hands the subscription token to the API proxy only, never to Claude', () => {
    expect(workflow).toMatch(/^permissions:\n\s+contents: read$/m);
    // Pinned to a full commit, whichever one dependabot last bumped it to.
    expect(workflow).toMatch(/^\s+uses: anthropics\/claude-code-action@[0-9a-f]{40} # v1$/m);
    expect(workflow).toContain('claude_code_oauth_token: held-by-the-proxy');
    expect(workflow.match(/secrets\.CLAUDE_CODE_OAUTH_TOKEN/g)).toHaveLength(1);
    expect(workflow).toContain('CLAUDE_REVIEW_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}');
    expect(workflow).toContain("classify_inline_comments: 'false'");
    expect(workflow).not.toContain('anthropic_api_key:');
    expect(workflow).not.toContain('anthropic_federation_rule_id:');
  });

  it('runs Sonnet, resolves PR stacks, and boots all live QA surfaces', () => {
    expect(workflow).toContain('--model sonnet');
    expect(workflow).toContain('--max-turns 60');
    expect(workflow).toContain('Agent,Task');
    expect(workflow).toContain('/tmp/pr-stack.md');
    expect(workflow).toContain('--trace /tmp/tmuxy-qa-trace.ndjson');
    expect(workflow).toContain('agent-browser --session qa-web');
    expect(workflow).toContain('agent-browser --session qa-sb');
    expect(workflow).toContain('tauri-driver --port 4444');
  });

  it('fences Claude and every QA surface from a script on the default branch', () => {
    expect(workflow).toContain('ref: ${{ github.event.repository.default_branch }}');
    expect(workflow).toContain(
      'cp bin/ci/claude-sandbox bin/ci/claude-api-proxy.mjs bin/ci/agent-output.mjs "$RUNNER_TEMP/trusted/"',
    );
    expect(workflow).toMatch(
      /"\$SANDBOX" setup\n\s+"\$SANDBOX" proxy\n\s+"\$SANDBOX" lock\n\s+"\$SANDBOX" check/,
    );
    expect(workflow).toContain(
      'path_to_claude_code_executable: ${{ runner.temp }}/trusted/claude-launch',
    );
    for (const launch of [
      '"$SANDBOX" run env RUST_LOG=',
      '"$SANDBOX" run npm run storybook',
      '"$SANDBOX" run tauri-driver',
      '"$SANDBOX" run ./target/debug/tmuxy 2>',
    ]) {
      expect(workflow).toContain(launch);
    }
    expect(workflow).not.toMatch(
      /^\s+(?:\.\/target\/debug\/tmuxy 2>|tauri-driver --port|npm run storybook)/m,
    );
    expect(workflow).not.toMatch(/mcp__github/);
    expect(workflow).not.toMatch(/^\s+GH_TOKEN:.*\n(?:.*\n){0,3}\s+uses: anthropics/m);
  });

  it('posts from a job that never holds the Claude token and never runs the PR', () => {
    const [review, publish] = workflow.split('\n  publish:\n');
    expect(review).toMatch(/permissions:\n\s+contents: read\n\s+pull-requests: read\n/);
    expect(publish).toBeDefined();
    expect(publish).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
    expect(publish).not.toContain('pr-stack');
    expect(publish).toContain('persist-credentials: false');
    expect(publish).toContain('bin/ci/claude-review-publish');
  });

  it('fences the agent: own user, no DNS, loopback and the Claude API, checked before Claude starts', () => {
    const sandbox = read('bin/ci/claude-sandbox');
    expect(sandbox).toContain('--uid-owner');
    expect(sandbox).toMatch(/--dport 53 -j REJECT/);
    expect(sandbox).toContain('-o lo -j ACCEPT');
    expect(sandbox).toMatch(
      /-A CLAUDE_AGENT -o lo -j ACCEPT\n\s+sudo "\$ipt" -A CLAUDE_AGENT -j REJECT/,
    );
    expect(sandbox).not.toMatch(/--preserve-env=[^\n]*TOKEN/);
    expect(sandbox).toContain('ANTHROPIC_AUTH_TOKEN=held-by-the-proxy');
    for (const fence of [
      'no web',
      'no Claude API but through the proxy',
      'no GitHub',
      'no DNS',
      'no sudo',
      'no docker',
    ]) {
      expect(sandbox).toContain(`expect_fail "${fence}"`);
    }
    expect(sandbox).toContain('"WebFetch"');
    expect(sandbox).toContain('"Read(//proc/**)"');
    expect(sandbox).toContain('"CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1"');
  });

  it('withholds a review that carries anything shaped like a token, in the job that publishes it too', () => {
    const publish = read('bin/ci/claude-review-publish');
    expect(publish).toContain('agent-output.mjs" scan "$dir"');
  });
});

describe.each([
  ['.github/workflows/claude-review.yml', 'claude-agent', '/tmp/claude-review'],
  ['.github/workflows/agy-review.yml', 'agy-agent', '/tmp/agy-ci'],
  ['.github/workflows/agy-nightly-triage.yml', 'agy-agent', '/tmp/agy-ci'],
])('%s carries the agent output out of its reach', (file, agent, out) => {
  const workflow = read(file);
  const job = workflow.split('\n  publish:\n')[0];
  const steps = job.split(/\n(?= {6}- )/);

  it('reads it as the agent, from the default branch, never with a privileged copy', () => {
    expect(job).toContain('bin/ci/agent-output.mjs "$RUNNER_TEMP/trusted/"');
    expect(job).toContain(`node "$COLLECT" collect ${agent} "$RUNNER_TEMP/`);
    // A privileged copy FROM the agent's directory follows whatever link it left.
    expect(job).not.toMatch(new RegExp(`sudo (?:cp|find)(?: -\\S+)* ${out}/`));
  });

  it('uploads only what a collect step scanned, from a directory it alone wrote', () => {
    const uploads = steps.flatMap((step, i) => (step.includes('upload-artifact@') ? [i] : []));
    expect(uploads.length).toBeGreaterThan(0);
    for (const i of uploads) {
      const path = /path: (.+)/.exec(steps[i])?.[1];
      expect(path, steps[i]).toMatch(/^\$\{\{ runner\.temp \}\}\/[a-z-]+$/);
      const dir = path.split('/').pop();
      const collects = steps
        .slice(0, i)
        .filter((step) => step.includes(`collect ${agent} "$RUNNER_TEMP/${dir}`));
      expect(collects, `${file}: ${path}`).not.toEqual([]);
    }
  });
});

describe.each(['.github/workflows/claude-review.yml', '.github/workflows/agy-review.yml'])(
  'the stack walk of %s takes no branch name as shell',
  (file) => {
    const workflow = read(file);
    const walk = workflow
      .slice(
        workflow.indexOf("<<'EOF'\n") + "<<'EOF'\n".length,
        workflow.indexOf('\n          EOF\n'),
      )
      .replace(/^ {10}/gm, '');
    const pr = (number, headRefName, baseRefName, more = {}) => ({
      number,
      title: `pr ${number}`,
      headRefName,
      headRefOid: SHA,
      baseRefName,
      url: `https://example.test/${number}`,
      author: { login: 'someone' },
      isDraft: false,
      isCrossRepository: false,
      ...more,
    });
    /** The walk's exit status, what it said, and the env file it wrote, if it got that far. */
    const walked = (root, open) => {
      const dir = mkdtempSync(join(tmpdir(), 'pr-stack-'));
      try {
        const run = spawnSync(
          process.execPath,
          ['-', String(root.number), JSON.stringify(root), JSON.stringify(open)],
          {
            input: walk,
            encoding: 'utf8',
            env: { PATH: process.env.PATH, PR_STACK_DIR: dir, GITHUB_ENV: join(dir, 'github-env') },
          },
        );
        const env = join(dir, 'pr-stack.env');
        return {
          status: run.status,
          stderr: run.stderr,
          env: existsSync(env) ? readFileSync(env, 'utf8') : null,
        };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const hostile = 'x$(touch${IFS}/tmp/owned)';

    it('reads what the walk wrote as text, and asks GitHub which PRs come from a fork', () => {
      expect(workflow).not.toMatch(/^\s*(source|\.) \/tmp\/pr-stack\.env/m);
      expect(workflow).toContain(
        `TOP_HEAD_REF="$(sed -n 's/^TOP_HEAD_REF=//p' /tmp/pr-stack.env)"`,
      );
      expect(workflow.match(/isDraft,isCrossRepository\)"/g)).toHaveLength(2);
    });

    it('refuses a root PR that comes from a fork', () => {
      const root = pr(7, 'feature', 'main', { isCrossRepository: true });
      expect(walked(root, [root])).toMatchObject({
        status: 1,
        stderr: expect.stringContaining('comes from a fork'),
        env: null,
      });
    });

    it('refuses a branch name that holds shell syntax, and writes nothing', () => {
      const root = pr(7, hostile, 'main');
      expect(walked(root, [root])).toMatchObject({
        status: 1,
        stderr: expect.stringContaining('branch name'),
        env: null,
      });
    });

    it("leaves a fork's PR out of the stack, and puts this repository's on top", () => {
      const root = pr(7, 'feature', 'main');
      const fork = pr(8, hostile, 'feature', { isCrossRepository: true });
      expect(walked(root, [root, fork])).toMatchObject({
        status: 0,
        env: expect.stringContaining('TOP_PR=7\nTOP_HEAD_REF=feature\n'),
      });
      const ours = pr(9, 'feature-2', 'feature');
      expect(walked(root, [root, fork, ours]).env).toContain('TOP_PR=9\nTOP_HEAD_REF=feature-2\n');
    });
  },
);
