import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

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
      '"$AGENT_HOME/.gemini/antigravity-cli/antigravity-oauth-token-unified-session"',
    );
    expect(sandbox).toContain(
      '"$AGENT_HOME/.gemini/antigravity-cli/cache/antigravity-keyring-unavailable"',
    );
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
