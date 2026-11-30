#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { checkBlindWaitRatchet } from './blind-waits.mjs';
import { listFiles } from './list-files.mjs';
import { checkBareTimers } from './bare-timers.mjs';
import { checkCssTokens } from './css-tokens.mjs';
import { checkDocPaths } from './doc-paths.mjs';
import { checkFeaturesCatalog } from './features-catalog.mjs';
import { checkFeaturesMcp } from './features-mcp.mjs';
import { checkFileTokenLimit } from './file-token-limit.mjs';
import { checkInvariantEnforcers } from './invariant-enforcers.mjs';
import { checkHomes } from './homes.mjs';
import { checkImportCycles } from './import-cycles.mjs';
import { checkPluginApi } from './plugin-api.mjs';
import { checkMirrors } from './mirrors.mjs';
import { checkLockfileVersion } from './lockfile-version.mjs';
import { checkShellArgv } from './shell-argv.mjs';
import { checkDuplication } from './duplication.mjs';
import { checkWorkflowPins } from './workflow-pins.mjs';
import { checkSkillRecipes } from './skill-recipes.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const errors = [];

function rel(p) {
  return path.relative(root, p).replaceAll('\\', '/');
}

function addError(message) {
  errors.push(message);
}

function findLine(content, index) {
  return content.slice(0, index).split('\n').length;
}

function checkControlModeEnforcement() {
  const protectedDirs = [
    'packages/tmuxy-ui/src',
    'packages/tmuxy-server/src',
    'packages/tmuxy-tauri-app/src',
  ];
  const exts = new Set(['.rs', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
  const patterns = [
    {
      name: 'rust command("tmux")',
      re: /(?:Command::new|process::(?:async_|pty_)?command)\(\s*"tmux"\s*[,)]/g,
    },
    {
      name: 'shell subprocess tmux call',
      re: /\b(?:spawn|exec|execFile|fork)\s*\([^\n]*["'`]tmux["'`]/g,
    },
  ];

  for (const dir of protectedDirs) {
    const abs = path.join(root, dir);
    const files = listFiles(abs, exts);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const { name, re } of patterns) {
        let match;
        while ((match = re.exec(content)) !== null) {
          const line = findLine(content, match.index);
          addError(
            `[control-mode] Forbidden ${name} in ${rel(file)}:${line}. Route tmux via control-mode adapters/router.`,
          );
        }
        re.lastIndex = 0;
      }
    }
  }
}

// The E2E suites verify through the DOM, not the tmux CLI (docs/TESTS.md):
// eslint.config.mjs bans these calls in the interaction helpers and the test
// files, and a config that stops banning one has weakened a rule.
function checkEslintBans() {
  const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
  for (const banned of ['tmuxExec', 'tmuxRun', 'tmuxCmd', 'execSync']) {
    if (!config.includes(`callee.name='${banned}'`)) {
      addError(
        `[eslint] eslint.config.mjs must ban ${banned} (no-restricted-syntax): tests verify via the DOM, not the tmux CLI. See docs/TESTS.md.`,
      );
    }
  }
}

function checkWorkflowInvariants() {
  const workflowsDir = path.join(root, '.github/workflows');
  const workflows = fs
    .readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml'))
    .map((name) => ({
      name,
      full: path.join(workflowsDir, name),
      content: fs.readFileSync(path.join(workflowsDir, name), 'utf8'),
    }));

  const lintAndTests = workflows.find((w) => w.name === 'lint-and-tests.yml');
  if (!lintAndTests) {
    addError('[workflow] Missing .github/workflows/lint-and-tests.yml');
  } else {
    if (!/^concurrency:\n/m.test(lintAndTests.content)) {
      addError('[workflow] lint-and-tests.yml must define top-level concurrency.');
    }
    const expectedGroup =
      "group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.head_ref || github.run_id }}";
    if (!lintAndTests.content.includes(expectedGroup)) {
      addError(
        '[workflow] lint-and-tests.yml concurrency.group drifted from the canonical PR/run_id policy.',
      );
    }
    if (!/cancel-in-progress:\s*true/.test(lintAndTests.content)) {
      addError('[workflow] lint-and-tests.yml must set concurrency.cancel-in-progress: true.');
    }
  }

  for (const wf of workflows) {
    if (wf.name === 'copilot-setup-steps.yml') {
      if (!/copilot-setup-steps:[\s\S]*?permissions:\n\s+contents:\s+read/m.test(wf.content)) {
        addError(
          '[workflow] copilot-setup-steps.yml must keep contents: read permissions on the copilot-setup-steps job.',
        );
      }
    } else if (!/^permissions:\n\s+contents:\s+/m.test(wf.content)) {
      addError(`[workflow] ${wf.name} must define top-level contents permissions.`);
    }

    for (const keyLine of cacheKeyLines(wf.content)) {
      if (!namespacesByOs([keyLine])) {
        addError(
          `[workflow] ${wf.name} cache key must include runner/matrix OS namespace: ${keyLine.trim()}`,
        );
      }
    }
  }

  // The same rule for the composite actions the workflows share their cache
  // steps through. A key there may take its namespace from an input, in which
  // case the input's default is what has to name the OS.
  const actionsDir = path.join(root, '.github/actions');
  for (const entry of fs.readdirSync(actionsDir)) {
    const file = path.join(actionsDir, entry, 'action.yml');
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    const inputDefault = (name) =>
      content.match(new RegExp(`^  ${name}:\\n(?:    .*\\n)*?    default:\\s*(.+)$`, 'm'))?.[1] ??
      '';
    for (const keyLine of cacheKeyLines(content)) {
      const defaults = [...keyLine.matchAll(/inputs\.([\w-]+)/g)].map((m) => inputDefault(m[1]));
      if (!namespacesByOs([keyLine, ...defaults])) {
        addError(
          `[workflow] .github/actions/${entry} cache key must include runner/matrix OS namespace: ${keyLine.trim()}`,
        );
      }
    }
  }
}

function cacheKeyLines(content) {
  return content.match(/^[ \t]*key:\s*.+$/gm) || [];
}

function namespacesByOs(texts) {
  return texts.some((text) => text.includes('runner.os') || text.includes('matrix.os'));
}

function checkDocsToScriptsConsistency() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const scripts = new Set(Object.keys(packageJson.scripts || {}));

  for (const workspace of packageJson.workspaces || []) {
    const pkgPath = path.join(root, workspace, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    for (const name of Object.keys(pkg.scripts || {})) scripts.add(name);
  }

  // Every doc, so a renamed file is caught by the doc that still names it.
  const commandDocs = [
    'AGENTS.md',
    'CONTRIBUTING.md',
    '.github/copilot-instructions.md',
    ...fs
      .readdirSync(path.join(root, 'docs'))
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => `docs/${name}`),
    ...listFiles(path.join(root, '.agents/skills'), new Set(['.md'])).map(rel),
  ];

  const requiredCanonicalCommands = [
    'bash bin/bootstrap',
    'npm run check:fast',
    'npm run check:full',
  ];

  for (const docPath of commandDocs) {
    const full = path.join(root, docPath);
    const content = fs.readFileSync(full, 'utf8');

    for (const match of content.matchAll(/npm run ([a-zA-Z0-9:_-]+)/g)) {
      const scriptName = match[1];
      if (!scripts.has(scriptName)) {
        addError(`[docs] ${docPath} references missing npm script: ${scriptName}`);
      }
    }
  }

  const agentsContent = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const copilotInstructions = fs.readFileSync(
    path.join(root, '.github/copilot-instructions.md'),
    'utf8',
  );
  const canonicalTargets = [agentsContent, copilotInstructions].join('\n');

  for (const command of requiredCanonicalCommands) {
    if (!canonicalTargets.includes(command)) {
      addError(`[docs] Missing canonical command in AGENTS/Copilot instructions: ${command}`);
    }
  }
}

checkControlModeEnforcement();
checkEslintBans();
checkWorkflowInvariants();
checkDocsToScriptsConsistency();
checkBlindWaitRatchet(root, addError);
checkFileTokenLimit(root, addError, (warning) => console.warn(`warning: ${warning}`));
checkInvariantEnforcers(root, addError);
checkPluginApi(root, addError);
checkFeaturesCatalog(root, addError);
checkFeaturesMcp(root, addError);
checkHomes(root, addError);
checkImportCycles(root, addError);
checkMirrors(root, addError);
checkDuplication(root, addError);
checkBareTimers(root, addError);
checkWorkflowPins(root, addError);
checkLockfileVersion(root, addError);
checkShellArgv(root, addError);
checkCssTokens(root, addError);
// Paths and job names the docs quote; --worktree counts untracked files as present.
checkDocPaths(root, addError, { worktree: process.argv.includes('--worktree') });
checkSkillRecipes(root, addError, { worktree: process.argv.includes('--worktree') });

if (errors.length > 0) {
  console.error('Repo policy checks failed:\n');
  for (const err of errors) {
    console.error(`- ${err}`);
  }
  process.exit(1);
}

console.log('Repo policy checks passed.');
