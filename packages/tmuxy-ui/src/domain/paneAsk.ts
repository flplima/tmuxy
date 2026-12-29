/**
 * Questions on a pane: pending sends (the pane side of `tmuxy pane send` into
 * someone else's pane), a restore's offers, and the questions a script or an
 * agent asks the person (`tmuxy pane ask`).
 *
 * `tmuxy pane send -t %3 'npm test' Enter`, run from another pane, does not
 * send the keys. It writes a question to the target pane's `@tmuxy-ask`
 * option and blocks; the pane draws the question over its own blurred
 * content, and whatever the user answers is written back to
 * `@tmuxy-ask-answer`, which the waiting CLI reads before it sends the keys
 * (yes) or gives up (no). The point of the round trip is that the sender —
 * usually an agent in another pane — learns exactly when the command started,
 * so it knows when the output is worth capturing.
 *
 * The option's value is base64 of a JSON object rather than the text itself:
 * `list-panes` rows are comma-separated, and the keys are free text. Base64
 * cannot contain a comma, so the payload rides the format unescaped no matter
 * what the keys say.
 *
 * `tmuxy pane ask` writes `kind: "question"` with the question and either its
 * choices or `text: true`, and reads back `<token>:choice:<n>`,
 * `<token>:text:<base64>` or `<token>:no` (`questionAnswer`). The protocol's
 * one writer is `packages/tmuxy-core/src/ask/prompt.rs`.
 */

import type { TmuxPane } from './client';
import { decodeBase64Text, encodeBase64Text } from './base64';
import { QUESTION_LIMITS } from './tmuxyConstants.gen';

export interface SendAsk {
  kind: 'send';
  /**
   * Identifies the question, so an answer can be pinned to the one that was on
   * screen. A question withdrawn and replaced while the user was reading gets
   * a new token, and the stale answer is ignored rather than acted on.
   */
  token: string;
  /** Who wants to send: the program in front in the sender's pane. */
  caller: string;
  /** The `send-keys` arguments, verbatim: literal text and key names. */
  keys: string[];
}

/**
 * A command a session restore offers to run again in a pane it brought back
 * (`tmuxy-core`'s `offer_payload`). No process waits on it: the client that
 * answers runs it (yes) or drops it (no) itself. Drawn as a one-line banner.
 */
export interface OfferAsk {
  kind: 'offer';
  token: string;
  command: string;
}

/**
 * A question a script or an agent asks the person (`tmuxy pane ask`), which
 * waits for the answer and prints it. Drawn over the pane as a send is.
 */
export interface QuestionAsk {
  kind: 'question';
  token: string;
  /** Who asks: the program in front in the asker's pane, or its process. */
  caller: string;
  question: string;
  /** One button each, in order; empty for a text question. */
  choices: string[];
  /** One line of text and Submit instead of buttons. */
  text: boolean;
}

export type PaneAsk = SendAsk | OfferAsk | QuestionAsk;

/** What the user chose. Written back as `<token>:<answer>`. */
export type AskAnswer = 'yes' | 'no';

/** A send question's answers, in the order they are shown. */
export const SEND_ANSWERS: readonly AskAnswer[] = ['yes', 'no'];

/**
 * How long a send question is on a pane before a key can answer it. One that
 * appears while the user types in the pane would otherwise take the Enter
 * already on its way as a Yes. Escape declines at once.
 */
export const SEND_ASK_ARM_MS = 400;

/** How a question was answered: a choice by its place, a line typed, or dismissed. */
export type QuestionReply = { choice: number } | { text: string } | 'dismiss';

/**
 * A question's token: `<pane>-<pid>-<n>`, `restore-<window>-<pane>`, or
 * a pane id after `restore-`. One word, which `quote` keeps one argument.
 */
const ASK_TOKEN = /^[\w.%-]+$/;

/**
 * Null for anything that is not a well-formed payload (an unset option, a
 * value caught half-written): a malformed option must never blur a pane behind
 * an overlay the user cannot dismiss.
 */
export function decodePaneAsk(raw: string | null | undefined): PaneAsk | null {
  if (!raw) return null;
  let json: string;
  try {
    json = decodeBase64Text(raw.trim());
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    const fields = parsed as Record<string, unknown>;
    const { token, kind, caller, keys, command } = fields;
    // The token is written back into a tmux command; one that is not a plain
    // word is not one tmuxy's `send` or a session restore wrote.
    if (typeof token !== 'string' || !ASK_TOKEN.test(token)) return null;
    if (kind === 'offer') {
      if (typeof command !== 'string' || !command) return null;
      return { kind: 'offer', token, command };
    }
    if (kind === 'question') return decodeQuestion(token, fields);
    if (!Array.isArray(keys) || keys.length === 0) return null;
    if (!keys.every((key): key is string => typeof key === 'string')) return null;
    return {
      kind: 'send',
      token,
      caller: typeof caller === 'string' && caller ? caller : 'a script',
      keys,
    };
  } catch {
    return null;
  }
}

export function paneAskFor(pane: Pick<TmuxPane, 'paneAsk'> | undefined | null): PaneAsk | null {
  return decodePaneAsk(pane?.paneAsk);
}

export function paneSendFor(pane: Pick<TmuxPane, 'paneAsk'> | undefined | null): SendAsk | null {
  const ask = paneAskFor(pane);
  return ask?.kind === 'send' ? ask : null;
}

export function paneOfferFor(pane: Pick<TmuxPane, 'paneAsk'> | undefined | null): OfferAsk | null {
  const ask = paneAskFor(pane);
  return ask?.kind === 'offer' ? ask : null;
}

/**
 * The question drawn over a pane, blurring it and taking its keys: a send or
 * a `tmuxy pane ask`, never an offer (a one-line banner the pane stays live
 * under). A pane holding one needs the user.
 */
export function paneOverlayAskFor(
  pane: Pick<TmuxPane, 'paneAsk'> | undefined | null,
): SendAsk | QuestionAsk | null {
  const ask = paneAskFor(pane);
  return ask && ask.kind !== 'offer' ? ask : null;
}

/** How many answers a question drawn over a pane offers to highlight. */
export function askAnswerCount(ask: SendAsk | QuestionAsk): number {
  return ask.kind === 'send' ? SEND_ANSWERS.length : ask.choices.length;
}

/**
 * The highlighted answer's place on a pane's question, from the app's
 * `askSelections`: the first until moved, and never past the last.
 */
export function askSelection(
  selections: Readonly<Record<string, number>>,
  paneId: string,
  count: number,
): number {
  return Math.min(selections[paneId] ?? 0, Math.max(0, count - 1));
}

/**
 * Whether Enter and the digits answer the question on `paneId` yet, from the
 * app's `askShown`: a send's takes them only after `SEND_ASK_ARM_MS`.
 */
export function askArmed(
  shown: Readonly<Record<string, { armed: boolean }>>,
  paneId: string,
): boolean {
  return shown[paneId]?.armed !== false;
}

/** C0, DEL and C1: what would let free text move the cursor or start an escape. */
function isControl(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

/** Free text from a script, as the overlay shows it: no control characters, cut at `max`. */
function plainText(text: string, max: number): string {
  return [...text]
    .filter((ch) => !isControl(ch))
    .slice(0, max)
    .join('');
}

/**
 * A question as `tmuxy pane ask` wrote it, held to its caps
 * (`QUESTION_LIMITS`, from `ask/prompt.rs`): anything on the socket can write
 * the option, so a longer one is cut here too rather than stretching the
 * overlay out of its pane.
 */
function decodeQuestion(token: string, fields: Record<string, unknown>): QuestionAsk | null {
  const { caller, question, choices, text } = fields;
  if (typeof question !== 'string' || !question.trim()) return null;
  const isText = text === true;
  // A choice is answered by its place, so one that cannot be shown voids the
  // question rather than shifting the ones after it.
  const words = isText ? [] : Array.isArray(choices) ? choices : [];
  if (!isText && words.length === 0) return null;
  if (!words.every((choice): choice is string => typeof choice === 'string' && !!choice.trim()))
    return null;
  const shown = words
    .slice(0, QUESTION_LIMITS.choices)
    .map((choice) => plainText(choice, QUESTION_LIMITS.choiceChars));
  const by = typeof caller === 'string' ? plainText(caller, QUESTION_LIMITS.callerChars) : '';
  return {
    kind: 'question',
    token,
    caller: by || 'a script',
    question: plainText(question, QUESTION_LIMITS.questionChars),
    choices: shown,
    text: isText,
  };
}

/** A question's answer as `@tmuxy-ask-answer` carries it, after `<token>:`. */
export function questionAnswer(reply: QuestionReply): string {
  if (reply === 'dismiss') return 'no';
  if ('choice' in reply) return `choice:${reply.choice}`;
  return `text:${encodeBase64Text(reply.text.slice(0, QUESTION_LIMITS.answerChars))}`;
}

/**
 * Key names `send-keys` turns into a character rather than a chord, by their
 * lower-case spelling: tmux reads a key's name without case.
 */
const KEY_TEXT: Record<string, string> = {
  enter: '\n',
  'c-m': '\n',
  '^m': '\n',
  kpenter: '\n',
  space: ' ',
  tab: '\t',
};

/**
 * tmux's named keys (`key-string.c`), lower case. The same list as
 * `NAMED_KEYS` in `packages/tmuxy-core/src/permissions/keys.rs`; both are
 * tested against `packages/protocol-fixtures/key_names.json`.
 */
const NAMED_KEYS = new Set([
  ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`),
  ...['ic', 'insert', 'dc', 'delete', 'home', 'end', 'npage', 'pagedown', 'pgdn', 'ppage'],
  ...['pageup', 'pgup', 'btab', 'space', 'bspace', 'tab', 'enter', 'escape'],
  ...['up', 'down', 'left', 'right', 'kp/', 'kp*', 'kp-', 'kp+', 'kp.', 'kpenter'],
  ...Array.from({ length: 10 }, (_, i) => `kp${i}`),
  ...['any', 'none', 'focusin', 'focusout', 'pastestart', 'pasteend'],
]);

/** The families of key names tmux numbers or suffixes (`MouseDown1Pane`, `User0`). */
const KEY_FAMILIES = ['mouse', 'wheel', 'doubleclick', 'tripleclick', 'secondclick', 'user'];

/**
 * Whether `send-keys` reads `arg` as a key rather than as text: a named key
 * without case, a `C-`/`M-`/`S-` chord, `^X`, or `0x..`. The rule of
 * `names_a_key` in `packages/tmuxy-core/src/permissions/keys.rs`.
 */
export function namesAKey(arg: string): boolean {
  const lower = arg.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const modified = (prefix: string) => lower.length > prefix.length && lower.startsWith(prefix);
  return (
    NAMED_KEYS.has(lower) ||
    KEY_FAMILIES.some((family) => lower.startsWith(family)) ||
    ['c-', 'm-', 's-'].some(modified) ||
    (arg.length === 2 && arg[0] === '^' && arg.charCodeAt(1) < 0x80) ||
    modified('0x')
  );
}

/**
 * Characters that draw as nothing, or reorder what is drawn around them: the
 * question would show other text than the shell gets. Every format character
 * (bidi controls, zero-width ones, the soft hyphen, tags), the fillers and the blank braille cell.
 */
const INVISIBLE = /[\p{Cf}\u115f\u1160\u2800\u3164\uffa0]/u;

/**
 * One character of typed text as the question shows it: a control as its
 * caret name (`‹^U›`, `‹^?›`) or code (`‹U+0085›`), an invisible one as its
 * code, a CR as the line break it types. Tab and LF show as themselves.
 */
function shownChar(ch: string): string {
  const code = ch.codePointAt(0) ?? 0;
  if (ch === '\t' || ch === '\n') return ch;
  if (ch === '\r') return '\n';
  if (code < 0x20) return `‹^${String.fromCharCode(code + 0x40)}›`;
  if (code === 0x7f) return '‹^?›';
  if (isControl(ch) || INVISIBLE.test(ch)) {
    return `‹U+${code.toString(16).toUpperCase().padStart(4, '0')}›`;
  }
  return ch;
}

/**
 * What the keys type, as the user would read it: arguments joined with
 * nothing between them (as `send-keys` sends them), a key that types a line
 * break (`Enter`, `enter`, `C-m`) as one, any other key name as `‹C-c›`, and
 * every control or invisible character in the text as a visible mark. The
 * Enter that ends the last line is what runs it, so it is not shown as an
 * empty line of its own.
 */
export function sentText(keys: readonly string[]): string {
  const shown = (key: string) => {
    if (!namesAKey(key)) return [...key].map(shownChar).join('');
    return KEY_TEXT[key.replace(/[A-Z]/g, (c) => c.toLowerCase())] ?? `‹${key}›`;
  };
  return keys.map(shown).join('').replace(/\n$/, '');
}

/**
 * Who is asking, as the question shows it: on one line, with every control or
 * invisible character marked as in the text it sends. An asker picks its own
 * name, and one that reorders what follows would show another command.
 */
export function callerText(caller: string): string {
  return [...caller.replace(/[\t\r\n]+/g, ' ')].map(shownChar).join('');
}

const INLINE_MAX_CHARS = 48;

export function sentTextIsLong(text: string): boolean {
  return text.includes('\n') || text.length > INLINE_MAX_CHARS;
}

/** Accessible dialog label for a pane question (`AskOverlay` and `PhoneAskSheet`). */
export function askDialogLabel(ask: SendAsk | QuestionAsk): string {
  return ask.kind === 'send'
    ? `${callerText(ask.caller)} wants to send ${sentText(ask.keys)}. Allow?`
    : `${callerText(ask.caller)} asks: ${ask.question}`;
}

/** Value for `data-ask-selected`: the highlighted answer id, or empty for text questions. */
export function askSelectedAttr(ask: SendAsk | QuestionAsk, selected: number): string {
  if (ask.kind === 'send') return SEND_ANSWERS[selected];
  return ask.text ? '' : String(selected);
}
