/**
 * `when`: the small condition language over context keys
 * (docs/CUSTOMIZATION.md, "Conditions").
 *
 *   expr    = and { "||" and }
 *   and     = unary { "&&" unary }
 *   unary   = "!" unary | "(" expr ")" | key [ op value ]
 *   op      = "==" | "!=" | "=~"
 *   value   = word | 'quoted' | "quoted" | /regex/flags
 *
 * A bare key is true when it is set and not empty, `0`, `off` or `false`.
 * An expression that does not parse is false, and the error is reported. A
 * regex that does not compile, is too long, or nests quantifiers (the shape
 * that backtracks for ever) matches nothing.
 */

export type WhenContext = Readonly<Record<string, string | undefined>>;

type Expr =
  | { kind: 'or' | 'and'; left: Expr; right: Expr }
  | { kind: 'not'; expr: Expr }
  | { kind: 'key'; key: string }
  | { kind: 'eq' | 'ne'; key: string; value: string }
  | { kind: 'match'; key: string; regex: RegExp | null };

export type ParsedWhen = { ok: true; expr: Expr } | { ok: false; error: string };

/** Longest regex source `=~` compiles, and longest value it is run over. */
export const MAX_REGEX_LENGTH = 200;
export const MAX_MATCH_INPUT = 4096;

const FALSY = new Set(['', '0', 'off', 'false']);
const KEY = /^[A-Za-z_][A-Za-z0-9_.-]*/;
const WORD = /^[A-Za-z0-9_.:/@+-]+/;
const FLAGS = /^[imsu]*$/;
/** A group holding a quantifier, quantified again: `(a+)+`, `(.*)*`, `(x|y+){2,}`. */
const NESTED_QUANTIFIER = /\([^()]*[+*}][^()]*\)\s*[+*{]/;

class WhenError extends Error {}

/** A compiled regex, or null for one that is invalid or unsafe to run. */
export function safeRegex(source: string, flags = ''): RegExp | null {
  if (source.length > MAX_REGEX_LENGTH || NESTED_QUANTIFIER.test(source) || !FLAGS.test(flags))
    return null;
  try {
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}

function parser(source: string) {
  let at = 0;
  const skip = () => {
    while (at < source.length && /\s/.test(source[at])) at++;
  };
  const peek = (token: string) => {
    skip();
    return source.startsWith(token, at);
  };
  const eat = (token: string) => {
    if (!peek(token)) return false;
    at += token.length;
    return true;
  };
  const fail = (what: string): never => {
    throw new WhenError(`${what} at column ${at + 1}`);
  };

  const quoted = (quote: string): string => {
    const end = source.indexOf(quote, at + 1);
    if (end === -1) fail('unclosed quote');
    const text = source.slice(at + 1, end);
    at = end + 1;
    return text;
  };

  const value = (): string => {
    skip();
    const c = source[at];
    if (c === "'" || c === '"') return quoted(c);
    const word = source.slice(at).match(WORD)?.[0];
    if (!word) return fail('expected a value');
    at += word.length;
    return word;
  };

  const regex = (): RegExp | null => {
    skip();
    if (source[at] !== '/') return safeRegex(value());
    let end = at + 1;
    while (end < source.length && source[end] !== '/') end += source[end] === '\\' ? 2 : 1;
    if (end >= source.length) fail('unclosed regex');
    const body = source.slice(at + 1, end);
    const flags = source.slice(end + 1).match(/^[a-z]*/)?.[0] ?? '';
    at = end + 1 + flags.length;
    return safeRegex(body, flags);
  };

  const unary = (): Expr => {
    // `!=` is an operator, never a negation.
    if (peek('!') && !peek('!=')) {
      at++;
      return { kind: 'not', expr: unary() };
    }
    if (eat('(')) {
      const inner = or();
      if (!eat(')')) fail('expected )');
      return inner;
    }
    skip();
    const key = source.slice(at).match(KEY)?.[0];
    if (!key) return fail('expected a key');
    at += key.length;
    if (eat('==')) return { kind: 'eq', key, value: value() };
    if (eat('!=')) return { kind: 'ne', key, value: value() };
    if (eat('=~')) return { kind: 'match', key, regex: regex() };
    return { kind: 'key', key };
  };

  const and = (): Expr => {
    let left = unary();
    while (eat('&&')) left = { kind: 'and', left, right: unary() };
    return left;
  };

  function or(): Expr {
    let left = and();
    while (eat('||')) left = { kind: 'or', left, right: and() };
    return left;
  }

  return {
    parse(): Expr {
      const expr = or();
      skip();
      if (at < source.length) fail(`unexpected "${source[at]}"`);
      return expr;
    },
  };
}

export function parseWhen(source: string): ParsedWhen {
  try {
    return { ok: true, expr: parser(source).parse() };
  } catch (error) {
    if (error instanceof WhenError) return { ok: false, error: error.message };
    throw error;
  }
}

/** A context value as a condition reads it: set, and not empty, `0`, `off` or `false`. */
export function truthy(value: string | undefined): boolean {
  return value !== undefined && !FALSY.has(value.trim().toLowerCase());
}

function evaluate(expr: Expr, context: WhenContext): boolean {
  switch (expr.kind) {
    case 'or':
      return evaluate(expr.left, context) || evaluate(expr.right, context);
    case 'and':
      return evaluate(expr.left, context) && evaluate(expr.right, context);
    case 'not':
      return !evaluate(expr.expr, context);
    case 'key':
      return truthy(context[expr.key]);
    case 'eq':
      return (context[expr.key] ?? '') === expr.value;
    case 'ne':
      return (context[expr.key] ?? '') !== expr.value;
    case 'match': {
      const text = context[expr.key] ?? '';
      return expr.regex !== null && text.length <= MAX_MATCH_INPUT && expr.regex.test(text);
    }
  }
}

const parsed = new Map<string, ParsedWhen>();

/**
 * Whether `when` holds in `context`. Empty or absent holds always; one that
 * does not parse never holds, and `report` hears why.
 */
export function evaluateWhen(
  when: string | undefined,
  context: WhenContext,
  report?: (error: string) => void,
): boolean {
  if (when === undefined || when.trim() === '') return true;
  let result = parsed.get(when);
  if (!result) {
    result = parseWhen(when);
    if (parsed.size > 256) parsed.clear();
    parsed.set(when, result);
  }
  if (!result.ok) {
    report?.(`when "${when}": ${result.error}`);
    return false;
  }
  return evaluate(result.expr, context);
}
