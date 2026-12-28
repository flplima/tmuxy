import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkWorkflowPins,
  floatingRunners,
  imagelessKeys,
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
      'cp bin/ci/claude-sandbox bin/ci/claude-api-proxy.mjs "$RUNNER_TEMP/trusted/"',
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

  it('withholds a review that carries anything shaped like an Anthropic token', () => {
    const publish = read('bin/ci/claude-review-publish');
    expect(publish).toContain("grep -rqaiE 'sk-ant-[a-z0-9_-]{8}'");
  });
});

describe('the agy nightly triage workflow fences its OAuth token and network', () => {
  const workflow = read('.github/workflows/agy-nightly-triage.yml');
  const [triageJob, publishJob] = workflow.split('\n  publish:\n');
  const triageBody = triageJob.slice(triageJob.indexOf('\n  triage:\n'));
  const [triageHeader, ...triageSteps] = triageBody.split(/\n(?= {6}- )/);
  const stepName = (step) => /name: (.+)/.exec(step)?.[1] ?? step.split('\n')[0].trim();

  it('triggers only on failed scheduled nightly runs on main or trusted manual dispatch', () => {
    expect(workflow).toMatch(/^permissions:\n\s+contents: read$/m);
    expect(workflow).not.toMatch(/^ {2}pull_request:/m);
    expect(workflow).not.toMatch(/^ {2}pull_request_target:/m);
    expect(workflow).not.toMatch(/^ {2}issue_comment:/m);
    expect(workflow).toMatch(/workflow_run:[\s\S]*?branches:\s*\[main\]/);
    expect(workflow).toContain(
      `(github.event_name == 'workflow_dispatch' && contains(fromJSON('["flplima", "laika-assistant"]'), github.actor))`,
    );
    expect(workflow).toContain("github.event.workflow_run.conclusion == 'failure'");
    expect(workflow).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(workflow).toContain("github.event.workflow_run.event == 'schedule'");
  });

  it('passes AGY_OAUTH_TOKEN_B64 exclusively to the Fence the agent step', () => {
    expect(workflow.match(/secrets\.AGY_OAUTH_TOKEN_B64/g)).toHaveLength(1);
    expect(triageHeader).not.toContain('AGY_OAUTH_TOKEN_B64');
    const secretSteps = triageSteps.filter((s) => s.includes('AGY_OAUTH_TOKEN_B64')).map(stepName);
    expect(secretSteps).toEqual(['Fence the agent']);
    expect(triageBody).toContain('ref: ${{ github.event.repository.default_branch }}');
    expect(triageBody).toContain(
      'cp bin/ci/agy-sandbox bin/ci/agy-connect-proxy.mjs "$RUNNER_TEMP/trusted/"',
    );
    expect(triageBody).toMatch(
      /"\$SANDBOX" setup\n\s+"\$SANDBOX" auth\n\s+"\$SANDBOX" proxy\n\s+"\$SANDBOX" lock\n\s+"\$SANDBOX" check/,
    );
    const stopIdx = triageSteps.findIndex((s) => stepName(s) === 'Stop the sandbox');
    const runIdx = triageSteps.findIndex((s) => stepName(s) === 'Run agy nightly triage');
    expect(stopIdx).toBeGreaterThan(runIdx);
    expect(triageSteps[stopIdx]).toMatch(/if: always\(\)/);
    expect(triageSteps[stopIdx]).toContain('"${SANDBOX:-true}" stop');
  });

  it('locks agy to monthly quota, a pinned SHA-512 binary, loopback iptables, and the CONNECT allowlist', () => {
    const sandbox = read('bin/ci/agy-sandbox');
    expect(sandbox).toContain('"useG1Credits": false');
    expect(sandbox).toContain('"enableTerminalSandbox": true');
    expect(sandbox).toContain('"disableSlashCommands": true');
    expect(sandbox).toContain('"read_file(/home/agy-agent/.gemini/**)"');
    expect(sandbox).toContain('"write_file(/home/agy-agent/.gemini/**)"');
    expect(sandbox).toContain('"read_file(/proc/**)"');
    expect(sandbox).toContain('"read_file(/etc/agy-ci/**)"');
    expect(sandbox).toContain('"command(sudo)"');
    expect(sandbox).toContain('"command(docker)"');
    expect(sandbox).toContain('"read_url(*)"');

    expect(sandbox).toMatch(/^AGY_VERSION=1\.6\.4$/m);
    expect(sandbox).toMatch(/^AGY_SHA512=[0-9a-f]{128}$/m);
    expect(sandbox).toContain('sha512sum "$tarball"');

    expect(sandbox).toContain('--uid-owner "$uid" -j AGY_AGENT');
    expect(sandbox).toContain('-p udp --dport 53 -j REJECT');
    expect(sandbox).toContain('-p tcp --dport 53 -j REJECT');
    expect(sandbox).toMatch(/-A AGY_AGENT -o lo -j ACCEPT\n\s+sudo "\$fw" -A AGY_AGENT -j REJECT/);
    expect(sandbox).not.toMatch(/--preserve-env=[^\n]*TOKEN/);
    expect(sandbox).toContain('--no-server');
    expect(sandbox).toContain('--sandbox');
    expect(sandbox).toContain('--settings /etc/agy-ci/settings.json');
    expect(sandbox).toContain('"$AGENT_HOME/.gemini/antigravity-unified-session"');
    expect(sandbox).toContain(
      'sudo rm -f "$AGENT_HOME/.gemini/antigravity-cli/antigravity-oauth-token-unified"',
    );

    for (const fence of [
      'no web',
      'no direct Google API',
      'no GitHub',
      'no GitHub via proxy',
      'no arbitrary host via proxy',
      'no DNS',
      'no sudo',
      'no docker',
    ]) {
      expect(sandbox).toContain(`assert_blocked "${fence}"`);
    }

    const proxy = read('bin/ci/agy-connect-proxy.mjs');
    expect(proxy).toContain("server.listen(port, '127.0.0.1'");
    expect(proxy).toContain('port === 443 && ALLOWED_HOSTS.has(target.host)');
  });

  it('publishes from a separate job without the OAuth secret and scans for Google and Anthropic tokens', () => {
    expect(triageBody).toMatch(
      /permissions:\n\s+contents: read\n\s+actions: read\n\s+issues: read\n/,
    );
    expect(publishJob).toBeDefined();
    expect(publishJob).not.toContain('AGY_OAUTH_TOKEN_B64');
    expect(publishJob).toMatch(/permissions:\n\s+contents: read\n\s+issues: write\n/);
    expect(publishJob).toContain('persist-credentials: false');
    expect(publishJob).toContain('bin/ci/agy-publish nightly');

    const publish = read('bin/ci/agy-publish');
    expect(publish).toContain('ya29\\.[a-z0-9._-]{16}');
    expect(publish).toContain('1//[a-z0-9._-]{16}');
    expect(publish).toContain('AIza[0-9a-z_-]{20}');
    expect(publish).toContain('"(refresh_token|access_token|id_token)"[[:space:]]*:');
    expect(publish).toContain('sk-ant-[a-z0-9_-]{8}');
  });
});

describe('the agy review workflow runs on a trusted comment only', () => {
  const workflow = read('.github/workflows/agy-review.yml');
  const [reviewJob, publishJob] = workflow.split('\n  publish:\n');
  const reviewBody = reviewJob.slice(reviewJob.indexOf('\n  review:\n'));
  const [reviewHeader, ...reviewSteps] = reviewBody.split(/\n(?= {6}- )/);
  const stepName = (step) => /name: (.+)/.exec(step)?.[1] ?? step.split('\n')[0].trim();

  it('starts only when flplima or laika-assistant comments `@agy review`', () => {
    expect(workflow).toMatch(/^permissions:\n(?:#.*\n)*\s+contents: read$/m);
    expect(workflow).not.toMatch(/^ {2}pull_request:/m);
    expect(workflow).not.toMatch(/^ {2}pull_request_target:/m);
    expect(workflow).toContain(
      `contains(fromJSON('["flplima", "laika-assistant"]'), github.actor) &&`,
    );
    expect(workflow).toContain(
      "(github.event_name == 'issue_comment' && github.event.issue.pull_request && contains(github.event.comment.body, '@agy review'))",
    );
    expect(workflow).toContain(
      "(github.event_name == 'pull_request_review_comment' && contains(github.event.comment.body, '@agy review'))",
    );
    expect(workflow).toContain(
      "(github.event_name == 'pull_request_review' && contains(github.event.review.body, '@agy review'))",
    );
  });

  it('passes AGY_OAUTH_TOKEN_B64 exclusively to the Fence the agent step', () => {
    expect(workflow.match(/secrets\.AGY_OAUTH_TOKEN_B64/g)).toHaveLength(1);
    expect(reviewHeader).not.toContain('AGY_OAUTH_TOKEN_B64');
    const secretSteps = reviewSteps.filter((s) => s.includes('AGY_OAUTH_TOKEN_B64')).map(stepName);
    expect(secretSteps).toEqual(['Fence the agent']);
  });

  it('runs Gemini Neon, resolves PR stacks, and boots all live QA surfaces inside the default-branch fence', () => {
    expect(reviewBody).toContain('ref: ${{ github.event.repository.default_branch }}');
    expect(reviewBody).toContain(
      'cp bin/ci/agy-sandbox bin/ci/agy-connect-proxy.mjs "$RUNNER_TEMP/trusted/"',
    );
    expect(reviewBody).toMatch(
      /"\$SANDBOX" setup\n\s+"\$SANDBOX" auth\n\s+"\$SANDBOX" proxy\n\s+"\$SANDBOX" lock\n\s+"\$SANDBOX" check/,
    );
    expect(reviewBody).toContain('"$SANDBOX" agy');
    expect(reviewBody).toContain('--model gemini-4-neon-medium');
    expect(reviewBody).toContain('/tmp/pr-stack.md');
    expect(reviewBody).toContain('--trace /tmp/tmuxy-qa-trace.ndjson');
    for (const launch of [
      '"$SANDBOX" run env RUST_LOG=',
      '"$SANDBOX" run npm run storybook',
      '"$SANDBOX" run tauri-driver',
      '"$SANDBOX" run ./target/debug/tmuxy 2>',
      '"$SANDBOX" run agent-browser --session qa-web',
      '"$SANDBOX" run agent-browser --session qa-sb',
    ]) {
      expect(reviewBody).toContain(launch);
    }
    expect(reviewBody).not.toMatch(
      /^\s+(?:\.\/target\/debug\/tmuxy 2>|tauri-driver --port|npm run storybook|agent-browser --session)/m,
    );

    const stopIdx = reviewSteps.findIndex((s) => stepName(s) === 'Stop background QA services');
    const runIdx = reviewSteps.findIndex((s) => stepName(s) === 'Run agy review (Gemini Neon)');
    expect(stopIdx).toBeGreaterThan(runIdx);
    expect(reviewSteps[stopIdx]).toMatch(/if: always\(\)/);
    expect(reviewSteps[stopIdx]).toContain('"${SANDBOX:-true}" stop');
  });

  it('posts from a separate job without the OAuth secret that never runs PR code', () => {
    expect(reviewBody).toMatch(
      /permissions:\n\s+contents: read\n\s+pull-requests: read\n\s+actions: read\n/,
    );
    expect(publishJob).toBeDefined();
    expect(publishJob).not.toContain('AGY_OAUTH_TOKEN_B64');
    expect(publishJob).not.toContain('pr-stack');
    expect(publishJob).toMatch(/permissions:\n\s+contents: write\n\s+pull-requests: write\n/);
    expect(publishJob).toContain('persist-credentials: false');
    expect(publishJob).toContain('bin/ci/agy-publish review');
  });
});
