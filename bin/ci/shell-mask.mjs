/**
 * A shell script with everything that is not code blanked out, offsets and
 * lines kept, so a rule can search it with a regex (bin/ci/shell-traps.mjs):
 * comments and heredoc text become spaces, quoted text becomes `_`. What a
 * shell still expands — `${…}` and `$(…)`, inside double quotes and unquoted
 * heredocs too — stays.
 *
 * `balanced` is false when a quote or a substitution never closed, which means
 * the script was misread (a `case` inside `$(…)` is the known way) and no rule
 * can be trusted on it.
 */

const HEREDOC = /^<<(-?)[ \t]*(\\|'|")?([A-Za-z_]\w*)(?:'|")?/;

/** The expansions an unquoted heredoc line performs; the rest of it is text. */
function heredocLine(line, quoted) {
  const out = line.replace(/[^\n]/g, ' ').split('');
  if (!quoted) {
    for (const match of line.matchAll(/\$\{[^}]*\}/g)) {
      out.splice(match.index, match[0].length, ...match[0]);
    }
  }
  return out.join('');
}

export function maskShell(source) {
  const out = source.split('');
  const stack = [{ kind: 'code', depth: 0 }];
  const pending = [];
  const blank = (from, to, char) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = char;
  };
  const closing = (from, quote, escapes) => {
    let k = from;
    while (k < source.length && source[k] !== quote) k += escapes && source[k] === '\\' ? 2 : 1;
    return k;
  };

  let i = 0;
  while (i < source.length) {
    const top = stack.at(-1);
    const c = source[i];
    const inQuotes = top.kind === 'dq';
    const nested = top.kind === 'brace' && stack.at(-2).kind === 'dq';

    if (c === '\\') {
      if (source[i + 1] !== '\n') blank(i, i + 2, '_');
      i += 2;
    } else if (c === '$' && source[i + 1] === '{') {
      stack.push({ kind: 'brace' });
      i += 2;
    } else if (c === '$' && source[i + 1] === '(') {
      stack.push({ kind: 'code', depth: 0, substitution: true });
      i += 2;
    } else if (c === '"') {
      if (inQuotes) stack.pop();
      else stack.push({ kind: 'dq' });
      i += 1;
    } else if (inQuotes) {
      if (c !== '$') blank(i, i + 1, '_');
      i += 1;
    } else if (c === '$' && source[i + 1] === "'" && !nested) {
      const end = closing(i + 2, "'", true);
      blank(i + 2, end, '_');
      if (end >= source.length) return { code: out.join(''), balanced: false };
      i = end + 1;
    } else if (c === '$') {
      // `$#` and `$$` are variables, not a comment or the start of another.
      i += source[i + 1] === '#' || source[i + 1] === '$' ? 2 : 1;
    } else if (c === "'" && !nested) {
      const end = closing(i + 1, "'", false);
      blank(i + 1, end, '_');
      if (end >= source.length) return { code: out.join(''), balanced: false };
      i = end + 1;
    } else if (top.kind === 'brace') {
      if (c === '}') stack.pop();
      i += 1;
    } else if (c === '#' && (i === 0 || /[\s;&|()]/.test(source[i - 1]))) {
      let end = source.indexOf('\n', i);
      if (end === -1) end = source.length;
      blank(i, end, ' ');
      i = end;
    } else if (c === '<' && source.startsWith('<<<', i)) {
      i += 3;
    } else if (c === '<' && HEREDOC.test(source.slice(i, i + 80))) {
      const [whole, dash, quote, word] = HEREDOC.exec(source.slice(i, i + 80));
      pending.push({ word, dash: dash === '-', quoted: Boolean(quote) });
      i += whole.length;
    } else if (c === '\n' && pending.length) {
      i += 1;
      for (const doc of pending.splice(0)) {
        while (i < source.length) {
          let end = source.indexOf('\n', i);
          if (end === -1) end = source.length;
          const line = source.slice(i, end);
          const last = (doc.dash ? line.replace(/^\t+/, '') : line) === doc.word;
          out.splice(i, line.length, ...heredocLine(line, last || doc.quoted));
          i = end + 1;
          if (last) break;
        }
      }
    } else {
      if (c === '(') top.depth += 1;
      if (c === ')') {
        if (top.depth > 0) top.depth -= 1;
        else if (top.substitution) stack.pop();
      }
      i += 1;
    }
  }
  return { code: out.join(''), balanced: stack.length === 1 };
}
