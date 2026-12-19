// Values passed to tmux's format-expanding `-c`, `-n`, and `-s` flags in
// `packages/tmuxy-core/src/tmux_command/` must never be interpolated raw into
// a command string: they must go through `TmuxLiteral` (or `Word::Value` in
// `NewTab`, which renders through `TmuxLiteral`). Raw interpolation drops
// quoting, format-expands `#(...)`/`#{...}`, or splits the list on trailing `;`.
import fs from 'node:fs';
import path from 'node:path';
import { listFiles } from './list-files.mjs';

const TARGETS = ['packages/tmuxy-core/src/tmux_command.rs', 'packages/tmuxy-core/src/tmux_command'];

const TEST_FILE = /(^|\/|_)tests?(_[a-z0-9_]+)?\.rs$/;

// Raw `format!(... " ... -c {x} ..." ...)` / `-n {}` / `-s {}` interpolation.
const RAW_FLAG_FORMAT = /\bformat!\s*\(\s*"[^"]*(?:^|[\s'"])-[cns]\s+(?:'?\{[^"]*\}|"?\{[^"]*\})/g;

// Array/vec literal passing `"-c"`, `"-n"`, or `"-s"` paired with a bare
// expression rather than `value(...)` or `TmuxLiteral::new(...)`.
const RAW_FLAG_ARGV =
  /(?:own\s*\(\s*"-[cns]"\s*\)|"-[cns]"(?:\.into\(\)|\.to_string\(\))?)\s*,\s*([^\]\n,;]+)/g;

const SAFE_VALUE = /\b(?:value|TmuxLiteral::new)\s*\(/;

function stripTestTail(content) {
  const idx = content.indexOf('#[cfg(test)]');
  return idx === -1 ? content : content.slice(0, idx);
}

function lineOf(content, index) {
  return content.slice(0, index).split('\n').length;
}

export function findTmuxLiteralViolations(content) {
  const body = stripTestTail(content)
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
  const violations = [];

  for (const m of body.matchAll(RAW_FLAG_FORMAT)) {
    violations.push(
      `${lineOf(body, m.index)}: raw format! interpolation after -c/-n/-s (use TmuxLiteral)`,
    );
  }
  for (const m of body.matchAll(RAW_FLAG_ARGV)) {
    const expr = m[1].trim();
    if (!SAFE_VALUE.test(expr)) {
      violations.push(
        `${lineOf(body, m.index)}: raw value \`${expr}\` after -c/-n/-s (wrap in Word::Value or TmuxLiteral)`,
      );
    }
  }
  return violations;
}

export function checkTmuxLiteral(root, addError) {
  const files = [];
  for (const target of TARGETS) {
    const full = path.join(root, target);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isDirectory()) {
      files.push(...listFiles(full, new Set(['.rs'])));
    } else {
      files.push(full);
    }
  }
  for (const file of files) {
    const rel = path.relative(root, file).replaceAll('\\', '/');
    if (TEST_FILE.test(rel)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const v of findTmuxLiteralViolations(content)) {
      addError(`[tmux-literal] ${rel}:${v} (see bin/ci/tmux-literal.mjs)`);
    }
  }
}
