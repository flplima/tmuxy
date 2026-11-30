#!/usr/bin/env node
/**
 * Every piece of someone else's code a workflow runs is named by an immutable
 * id, so the build that ran yesterday is the build that runs today:
 *
 * - a remote `uses:` names a full 40-character commit sha, never a tag or a
 *   branch (either can be moved to new code by whoever controls that repo —
 *   CVE-2025-30066 was a tag moved under every workflow that used it). The tag
 *   stays as a trailing comment, which is what Dependabot updates with the sha;
 * - a `cargo install` names `--version` and `--locked`, so neither the crate
 *   nor its dependency tree is whatever crates.io serves on the day.
 *
 * The runner is held the same way:
 *
 * - no `*-latest` image: GitHub moves that label to a new release on its own
 *   day, with other system libraries and other packages;
 * - a cache key (and its `restore-keys`) names the runner image, through
 *   `./.github/actions/runner-image` as the step `image`, so nothing built on
 *   one release is restored onto the next. `IMAGE_INDEPENDENT` counts the
 *   keys of caches that hold only data.
 *
 * Part of the policy check (bin/ci/policy.mjs), which names every offender.
 */
import fs from 'node:fs';
import path from 'node:path';

const USES = /^\s*(?:- )?uses:\s*['"]?([^\s'"#]+)/;
const PINNED = /@[0-9a-f]{40}$/;
const CARGO_INSTALL = /\bcargo install\b(.*)$/;

/** `[line, problem]` for every unpinned action or install in one workflow or action file. */
export function unpinned(content) {
  const problems = [];
  content.split('\n').forEach((text, i) => {
    if (/^\s*#/.test(text)) return;
    const uses = USES.exec(text)?.[1];
    // `./` is this repository's own action; `docker://` is out of scope here.
    if (uses && !uses.startsWith('./') && !uses.startsWith('docker://') && !PINNED.test(uses)) {
      problems.push([i + 1, `${uses} is not pinned to a commit sha`]);
    }
    const install = CARGO_INSTALL.exec(text)?.[1];
    if (install !== undefined && !(/--version[ =]\S/.test(install) && /--locked\b/.test(install))) {
      problems.push([i + 1, `cargo install${install} needs --version and --locked`]);
    }
  });
  return problems;
}

const FLOATING = /\b(?:ubuntu|macos|windows)-latest\b/;

/** `[line, problem]` for every runner label that moves. */
export function floatingRunners(content) {
  return content.split('\n').flatMap((text, i) => {
    const label = FLOATING.exec(text.replace(/(^|\s)#.*$/, ''))?.[0];
    return label ? [[i + 1, `${label} moves: name the image's release`]] : [];
  });
}

const IMAGE_KEY = '${{ steps.image.outputs.id }}';
const IMAGE_STEP =
  /- uses: \.\/\.github\/actions\/runner-image\n\s+id: image\b|- id: image\n\s+uses: \.\/\.github\/actions\/runner-image\b/;
const CACHE_STEP = /uses:\s*(?:actions\/cache(?:\/\w+)?|swatinem\/rust-cache)@/;
const KEY = /^(\s*)(key|prefix-key|shared-key|restore-keys):\s*(.*)$/;

/**
 * Caches of data that any image reads the same: the nightly ledgers' verdict
 * files, and a published release's AppImage. The number is the key lines that
 * carry the name today; it only goes down.
 */
export const IMAGE_INDEPENDENT = {
  '-nightly-ledger-': 3,
  '-nightly-matrix-ledger-': 3,
  '-release-appimage-amd64-': 2,
};

/** The steps of a file, each with the line it starts on. */
function steps(content) {
  const found = [{ line: 1, lines: [] }];
  content.split('\n').forEach((text, i) => {
    if (/^\s*- /.test(text)) found.push({ line: i + 1, lines: [] });
    found.at(-1).lines.push(text);
  });
  return found;
}

/** `[line, key]` for every key a cache step names, a `|` block's lines each. */
function cacheKeys({ line, lines }) {
  const keys = [];
  for (let i = 0; i < lines.length; i++) {
    const match = KEY.exec(lines[i]);
    if (!match) continue;
    if (!/^[|>]/.test(match[3])) {
      keys.push([line + i, match[3]]);
      continue;
    }
    while (i + 1 < lines.length && lines[i + 1].search(/\S/) > match[1].length) {
      i += 1;
      keys.push([line + i, lines[i].trim()]);
    }
  }
  return keys;
}

/**
 * `[line, problem]` for every cache key in one file that does not name the
 * runner image; `exempt` collects, per `IMAGE_INDEPENDENT` name, the keys let
 * through.
 */
export function imagelessKeys(content, exempt = {}) {
  const problems = [];
  for (const step of steps(content)) {
    const text = step.lines.join('\n');
    if (!CACHE_STEP.test(text)) continue;
    const keys = cacheKeys(step);
    if (keys.length === 0) {
      problems.push([step.line, `this cache has no key naming the runner image (${IMAGE_KEY})`]);
    }
    for (const [line, key] of keys) {
      const data = Object.keys(IMAGE_INDEPENDENT).find((name) => key.includes(name));
      if (data) {
        exempt[data] = (exempt[data] ?? 0) + 1;
      } else if (!key.includes(IMAGE_KEY)) {
        problems.push([line, `cache key without the runner image (${IMAGE_KEY}): ${key}`]);
      } else if (!IMAGE_STEP.test(content)) {
        problems.push([line, 'no step `image` that uses ./.github/actions/runner-image']);
      }
    }
  }
  return problems;
}

/** The workflow and composite-action files under `root`/.github, relative to `root`. */
export function workflowFiles(root) {
  const workflows = path.join(root, '.github/workflows');
  const actions = path.join(root, '.github/actions');
  return [
    ...fs
      .readdirSync(workflows)
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => `.github/workflows/${name}`),
    ...fs
      .readdirSync(actions)
      .filter((name) => fs.existsSync(path.join(actions, name, 'action.yml')))
      .map((name) => `.github/actions/${name}/action.yml`),
  ].sort();
}

/** The policy check (bin/ci/policy.mjs). */
export function checkWorkflowPins(root, addError) {
  const exempt = {};
  for (const file of workflowFiles(root)) {
    const content = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [line, problem] of [
      ...unpinned(content),
      ...floatingRunners(content),
      ...imagelessKeys(content, exempt),
    ]) {
      addError(`${file}:${line}: ${problem}`);
    }
  }
  for (const [name, count] of Object.entries(IMAGE_INDEPENDENT)) {
    const found = exempt[name] ?? 0;
    if (found !== count) {
      addError(
        `[workflow] ${found} cache keys named ${name}, ${count} allowed without the runner image: ` +
          `${found < count ? 'lower' : 'do not raise'} IMAGE_INDEPENDENT in bin/ci/workflow-pins.mjs`,
      );
    }
  }
}
