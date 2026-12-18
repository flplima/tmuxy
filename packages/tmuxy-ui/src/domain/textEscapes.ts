/** Text made safe to hand on: controls taken out, JSON put in printable ASCII, or a tmux string quoted. */

const PASTE_CONTROLS = new Set(['\t', '\n', '\r']);

/** C0 (NUL and ESC among them), DEL, and C1 (U+0080–U+009F, where U+009B is CSI). */
function isPasteControl(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (code < 0x20 || (code >= 0x7f && code <= 0x9f)) && !PASTE_CONTROLS.has(ch);
}

/**
 * `text` with every control character but tab, newline and carriage return
 * removed.
 *
 * Removing the two bracketed-paste markers is not enough: a program that parses
 * its input as ECMA-48 reads `ESC [ 0201 ~`, or the C1 CSI `U+009B 201 ~`, as the
 * end of the paste just as well, and runs what follows as typed keys. Without
 * ESC and C1 nothing in the text can start an escape sequence, so no spelling
 * of the end marker survives. tmux 3.7 and later make an ESC in a pasted
 * buffer visible (`^[`) on their own, but pass U+009B through as the UTF-8
 * character it is, and older tmux passes both. Plain text from a clipboard
 * has no use for the rest of C0 either, so those go too rather than being
 * argued one by one.
 */
export function withoutControls(text: string): string {
  return Array.from(text)
    .filter((ch) => !isPasteControl(ch))
    .join('');
}

/**
 * `json` as one line of printable ASCII: every other character a `\uXXXX`
 * escape. The same JSON value, since JSON text has such a character only
 * inside a string, where the escape means the character itself.
 */
export function asciiJson(json: string): string {
  return json.replace(
    /[^\x20-\x7e]/g,
    (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

const PLAIN_IN_DOUBLE_QUOTES = /^[A-Za-z0-9 !%&'()*+,\-./:<=>?@[\]^_`|]$/;

const utf8 = new TextEncoder();

/**
 * `text` as a double-quoted tmux string, every character outside a plain set
 * an octal byte escape (`\012` for a newline). The escapes cover what tmux's parser would otherwise read as syntax — the
 * quote, `\`, `$` and `~` (expanded inside double quotes), `;`, the `#{`
 * of a format — and, above all, the newline: control mode reads one command
 * per line, so a raw one would end the command there. Non-ASCII goes as its
 * UTF-8 bytes, which tmux reassembles.
 */
export function tmuxDoubleQuoted(text: string): string {
  let out = '';
  for (const ch of text) {
    if (PLAIN_IN_DOUBLE_QUOTES.test(ch)) {
      out += ch;
      continue;
    }
    for (const byte of utf8.encode(ch)) out += '\\' + byte.toString(8).padStart(3, '0');
  }
  return `"${out}"`;
}
