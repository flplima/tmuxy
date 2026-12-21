// The CLI's shell scripts (`packages/tmuxy-cli/bin/tmuxy/*` and the
// dispatcher) pass text to two kinds of command that read a leading dash as
// an option:
//
// - `basename` and `dirname`: a path that starts with a dash (`-notes.md`) is
//   an option they refuse, so every call puts `--` first;
// - a tmux command: tmux reads options until the first word that does not
//   start with a dash, or `--`, so a command whose first operand is a value
//   the script interpolates (`"$name"`, `$(shquote "$name")`) reads a name
//   such as `-1` as flags and is refused. That operand goes after `--`
//   (`$(operand "$name")` in `_lib`). A flag's own argument (`-t "$pane"`)
//   needs none, and neither does a `$flags` (`$args`, `$opts`,
//   `${VAR:+-t …}`), which holds options (a name with flag, arg or opt in it), nor a `"$CONSTANT"` in capitals,
//   which the scripts keep for values they set themselves (`$OPT_*`).
//
// The tmux half reads each line that calls tmux (`_run_safe`, `_tmux`,
// `_tmux_read`), word by word, up to the end of the command.
import fs from 'node:fs';
import path from 'node:path';

const CLI_DIR = 'packages/tmuxy-cli/bin/tmuxy';
const DISPATCHER = 'packages/tmuxy-cli/bin/tmuxy-cli';

/** Option letters that take an argument in the commands the CLI sends. */
const TAKES_ARGUMENT = new Set('tsScnbBTFexyNIl'.split(''));
const TMUX_CALL = /(?:^|[\s;(&|])(_run_safe|_tmux_read|_tmux)\s+/g;
const PATH_CALL = /(?:^|[\s;(`|&])(basename|dirname)(?=\s|$)(?!\s+--(?:\s|$))/g;
const COMMAND_END = new Set(['||', '&&', '|', ';', '\\;', ')']);

/** The words of `text` as a shell splits them, `$( )`, `${ }` and quotes kept whole. */
export function shellWords(text) {
  const words = [];
  const open = [];
  let word = '';
  const flush = () => {
    if (word) words.push(word);
    word = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const top = open.at(-1);
    if (top === "'") {
      if (ch === "'") open.pop();
    } else if (ch === '\\') {
      word += ch + (text[++i] ?? '');
      continue;
    } else if (ch === '$' && (text[i + 1] === '(' || text[i + 1] === '{')) {
      open.push(text[i + 1] === '(' ? ')' : '}');
      word += ch + text[++i];
      continue;
    } else if (top === '"') {
      if (ch === '"') open.pop();
    } else if (ch === "'" || ch === '"') {
      open.push(ch);
    } else if (top && ch === top) {
      open.pop();
    } else if (!top && ch === ')') {
      flush();
      words.push(')');
      continue;
    } else if (!top && /\s/.test(ch)) {
      flush();
      continue;
    }
    word += ch;
  }
  flush();
  return words;
}

/** An unquoted variable that holds options: `$flags`, `$args`, `${PANE:+-t …}`, `${target_args[@]+"${target_args[@]}"}`. */
const OPTIONS_VARIABLE =
  /^\$(\{\w+:\+|\{\w*(?:flag|arg|opt)s?\w*\[@\]:?\+|\{?\w*(?:flag|arg|opt)s?\w*(?:\[@\])?\}?$)/;

/** A variable in capitals, which the scripts keep for what they set themselves (`$OPT_*`). */
const SCRIPT_CONSTANT = /^"\$\{?[A-Z][A-Z0-9_]*\}?"$/;

/** A word that carries one interpolated value, which may start with a dash. */
const isValue = (word) =>
  /^"?\$\((?:shquote|tmux_run_shell_(?:format_)?arg)\s+"?\$/.test(word) ||
  (/^"\$/.test(word) && !SCRIPT_CONSTANT.test(word));

/**
 * The first operand of the tmux command in `words` (its verb first), when it
 * is an interpolated value that no `--` comes before; else null.
 */
export function unguardedOperand(words) {
  let takesNext = false;
  for (const raw of words.slice(1)) {
    const word = raw.replace(/^"/, '');
    if (COMMAND_END.has(word) || /^\d?>/.test(word)) return null;
    if (takesNext) {
      takesNext = false;
      continue;
    }
    if (word === '--' || word.startsWith('$(operand')) return null;
    if (/^-[A-Za-z]+$/.test(word)) {
      takesNext = TAKES_ARGUMENT.has(word.at(-1));
      continue;
    }
    if (OPTIONS_VARIABLE.test(word.replace(/"$/, ''))) continue;
    return isValue(raw) ? raw : null;
  }
  return null;
}

/** The code lines of a script: no comment lines, no heredoc bodies. */
export function codeLines(content) {
  const lines = [];
  let heredoc = null;
  content.split('\n').forEach((line, i) => {
    if (heredoc) {
      if (line.trim() === heredoc) heredoc = null;
      return;
    }
    if (/^\s*#/.test(line)) return;
    const opens = line.match(/<<-?\s*['"]?(\w+)['"]?/);
    if (opens) heredoc = opens[1];
    lines.push({ n: i + 1, text: line });
  });
  return lines;
}

/** Every violation in one script's text, as `line: what`. */
export function violations(content) {
  const found = [];
  for (const { n, text } of codeLines(content)) {
    for (const m of text.matchAll(PATH_CALL)) {
      found.push(`${n}: \`${m[1]}\` without \`--\``);
    }
    for (const m of text.matchAll(TMUX_CALL)) {
      let words = shellWords(text.slice(m.index + m[0].length));
      // `_run_safe "verb …"`: the command is one double-quoted string.
      if (/^".*"$/s.test(words[0] ?? '')) words = shellWords(words[0].slice(1, -1));
      const operand = unguardedOperand(words);
      if (operand) {
        found.push(`${n}: tmux \`${words[0]}\` takes ${operand} as an operand with no \`--\``);
      }
    }
  }
  return found;
}

export function checkShellArgv(root, addError) {
  const dir = path.join(root, CLI_DIR);
  const files = [...fs.readdirSync(dir).map((name) => path.join(CLI_DIR, name)), DISPATCHER].filter(
    (file) => !file.endsWith('.json'),
  );
  for (const file of files) {
    for (const v of violations(fs.readFileSync(path.join(root, file), 'utf8'))) {
      addError(`[cli] ${file}:${v} (see bin/ci/shell-argv.mjs)`);
    }
  }
}
