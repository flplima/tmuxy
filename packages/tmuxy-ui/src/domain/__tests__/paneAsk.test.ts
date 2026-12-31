import { describe, expect, it } from 'vitest';
import {
  decodePaneAsk,
  paneAskFor,
  paneOfferFor,
  paneOverlayAskFor,
  paneSendFor,
  questionAnswer,
  namesAKey,
  askDialogLabel,
  callerText,
  sentText,
  sentTextIsLong,
} from '../paneAsk';
import { readFileSync } from 'node:fs';

/** The key names the server's `names_a_key` is tested against too. */
const keyNames = JSON.parse(
  readFileSync(
    new URL('../../../../protocol-fixtures/key_names.json', import.meta.url).pathname.replace(
      /^\/@fs/,
      '',
    ),
    'utf8',
  ),
) as { keys: string[]; text: string[] };
import { decodeBase64Text } from '../base64';

/** Encode a payload the way `packages/tmuxy-cli/bin/tmuxy/send` does. */
function encode(payload: unknown): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return btoa(String.fromCharCode(...bytes));
}

describe('decodePaneAsk', () => {
  it('reads back what the CLI wrote', () => {
    const ask = decodePaneAsk(
      encode({ token: '3-4821', caller: 'claude', keys: ['npm test', 'Enter'] }),
    );
    expect(ask).toEqual({
      kind: 'send',
      token: '3-4821',
      caller: 'claude',
      keys: ['npm test', 'Enter'],
    });
  });

  it('survives the characters that would break the list-panes row', () => {
    // A comma shifts every field after it in the comma-separated format, and
    // a quote breaks the JSON. Base64 is what makes both harmless — this is
    // the reason the payload is encoded at all.
    const keys = ['echo "build, test, deploy" it\'s all', 'Enter'];
    expect(paneSendFor({ paneAsk: encode({ token: 't', caller: 'claude', keys }) })?.keys).toEqual(
      keys,
    );
  });

  it('decodes the keys as UTF-8, not as one byte per character', () => {
    // atob yields bytes; read as Latin-1 an accent comes back as mojibake, and
    // what the user is asked to allow is not what would be sent.
    const keys = ['echo suíte 🚀'];
    expect(paneSendFor({ paneAsk: encode({ token: 't', caller: 'claude', keys }) })?.keys).toEqual(
      keys,
    );
  });

  it('treats an unset option as no question', () => {
    expect(decodePaneAsk(undefined)).toBeNull();
    expect(decodePaneAsk(null)).toBeNull();
    expect(decodePaneAsk('')).toBeNull();
  });

  it('refuses a payload it cannot read rather than blurring the pane', () => {
    // A half-written option caught mid-round-trip must not leave a pane behind
    // an overlay with nothing in it and no way to dismiss it.
    expect(decodePaneAsk('not base64 at all!')).toBeNull();
    expect(decodePaneAsk(btoa('{"token":'))).toBeNull();
    expect(decodePaneAsk(encode({ token: 't' }))).toBeNull();
    expect(decodePaneAsk(encode({ keys: ['ls'] }))).toBeNull();
    expect(decodePaneAsk(encode({ token: '', keys: ['ls'] }))).toBeNull();
    expect(decodePaneAsk(encode({ token: 't', keys: [] }))).toBeNull();
    expect(decodePaneAsk(encode({ token: 't', keys: ['ls', 3] }))).toBeNull();
    expect(decodePaneAsk(encode(['not', 'an', 'object']))).toBeNull();
  });

  it('refuses a token that is not a plain word', () => {
    // The token goes back into a tmux command when the user answers.
    for (const token of ["t'\nkill-server", 't x', 't;id']) {
      expect(decodePaneAsk(encode({ token, keys: ['ls'] }))).toBeNull();
    }
    for (const token of ['restore-0-1', 'restore-%0', '3-4821-17']) {
      expect(decodePaneAsk(encode({ token, keys: ['ls'] }))?.token).toBe(token);
    }
  });

  it('names an unknown caller rather than leaving a blank in the question', () => {
    expect(paneSendFor({ paneAsk: encode({ token: 't', keys: ['ls'] }) })?.caller).toBe('a script');
  });

  it('reads a restore offer as its own kind, never as a send', () => {
    const paneAsk = encode({ token: 'restore-0-1', kind: 'offer', command: 'htop -d 5' });
    expect(decodePaneAsk(paneAsk)).toEqual({
      kind: 'offer',
      token: 'restore-0-1',
      command: 'htop -d 5',
    });
    expect(paneOfferFor({ paneAsk })?.command).toBe('htop -d 5');
    expect(paneSendFor({ paneAsk })).toBeNull();
    // An offer with nothing to run is not an offer.
    expect(decodePaneAsk(encode({ token: 't', kind: 'offer', command: '' }))).toBeNull();
    expect(paneOfferFor({ paneAsk: encode({ token: 't', keys: ['ls'] }) })).toBeNull();
  });
});

describe('a tmuxy pane ask question', () => {
  /** What `ask/prompt.rs` writes for `tmuxy pane ask "Deploy?" --choice yes --choice no`. */
  const deploy = {
    token: '3-4821-17',
    kind: 'question',
    caller: 'claude',
    question: 'Deploy?',
    choices: ['yes', 'no'],
  };

  it('reads back the question, who asks and its choices, drawn over the pane as a send is', () => {
    const paneAsk = encode(deploy);
    expect(decodePaneAsk(paneAsk)).toEqual({ ...deploy, text: false });
    expect(paneOverlayAskFor({ paneAsk })?.kind).toBe('question');
    // Not a send: Cmd+Enter's "allow every send" never answers it.
    expect(paneSendFor({ paneAsk })).toBeNull();
    const text = encode({ ...deploy, choices: undefined, text: true, question: 'Branch?' });
    expect(decodePaneAsk(text)).toMatchObject({ kind: 'question', choices: [], text: true });
    // An offer is a banner over a live pane, not an overlay.
    const offer = encode({ token: 't', kind: 'offer', command: 'htop' });
    expect(paneOverlayAskFor({ paneAsk: offer })).toBeNull();
  });

  it('shows a script’s free text as one capped line, whatever was written to the option', () => {
    // Anything on the socket can write @tmuxy-ask: the CLI's own caps are
    // held here too, so the overlay stays inside its pane, and no control
    // character reaches the page.
    const ask = decodePaneAsk(
      encode({
        ...deploy,
        caller: `evil\u001b[2J${'c'.repeat(80)}`,
        question: `rm -rf /?\n${'q'.repeat(600)}`,
        choices: ['a'.repeat(90), 'b', 'c', 'd', 'e', 'f', 'g'],
      }),
    );
    expect(ask?.kind).toBe('question');
    if (ask?.kind !== 'question') return;
    expect(ask.caller).toBe(`evil[2J${'c'.repeat(53)}`);
    expect(ask.question).toHaveLength(500);
    expect(ask.question.startsWith('rm -rf /?q')).toBe(true);
    expect(ask.choices).toHaveLength(6);
    expect(ask.choices[0]).toHaveLength(60);
  });

  it('refuses a question it could not answer by the place of a choice', () => {
    // A choice is answered by its place: dropping a bad one would shift the
    // rest, and the CLI would print the wrong answer.
    for (const bad of [
      { ...deploy, question: '' },
      { ...deploy, choices: [] },
      { ...deploy, choices: undefined },
      { ...deploy, choices: ['yes', ''] },
      { ...deploy, choices: ['yes', 2] },
    ]) {
      expect(decodePaneAsk(encode(bad))).toBeNull();
    }
  });

  it('answers with a choice’s place, a line of text as UTF-8 base64, or no', () => {
    expect(questionAnswer({ choice: 1 })).toBe('choice:1');
    expect(questionAnswer('dismiss')).toBe('no');
    const typed = questionAnswer({ text: "fix: a, b; it's 🚀" });
    expect(typed).toMatch(/^text:[A-Za-z0-9+/=]*$/);
    expect(decodeBase64Text(typed.slice('text:'.length))).toBe("fix: a, b; it's 🚀");
    expect(questionAnswer({ text: '' })).toBe('text:');
  });
});

describe('paneAskFor', () => {
  it('reads the pane option, and finds nothing on a pane without one', () => {
    expect(paneAskFor({ paneAsk: encode({ token: 't', keys: ['ls'] }) })?.token).toBe('t');
    expect(paneAskFor({ paneAsk: null })).toBeNull();
    expect(paneAskFor(undefined)).toBeNull();
  });
});

describe('callerText', () => {
  // Left as it came, an override in the name reversed the command after it.
  it('marks what would reorder or hide the rest of the question, and stays on one line', () => {
    expect(callerText('a\u202eb')).toBe('a‹U+202E›b');
    expect(callerText('Your admin\u200b\napproved')).toBe('Your admin‹U+200B› approved');
    expect(callerText('Claude Code')).toBe('Claude Code');
    expect(askDialogLabel({ kind: 'send', token: 't', caller: '\u202ex', keys: ['ls'] })).toBe(
      '‹U+202E›x wants to send ls. Allow?',
    );
  });
});

describe('sentText', () => {
  it('joins the arguments with nothing between them, as send-keys types them', () => {
    expect(sentText(['npm', 'test'])).toBe('npmtest');
    expect(sentText(['npm test'])).toBe('npm test');
  });

  it('drops the Enter that runs the last line, and keeps the others as line breaks', () => {
    expect(sentText(['npm test', 'Enter'])).toBe('npm test');
    expect(sentText(['cd web', 'Enter', 'make', 'C-m'])).toBe('cd web\nmake');
  });

  it('shows any other key name as a key, and Space as a space', () => {
    expect(sentText(['C-c', 'ls', 'Space', '-la', 'Escape'])).toBe('‹C-c›ls -la‹Escape›');
  });

  // A control byte draws as nothing: `echo <Ctrl-U>rm -rf ~` would read as an
  // echo while the shell, the line erased, runs `rm`.
  it('marks every control, bidi and zero-width character in the text', () => {
    expect(sentText(['echo \u0015rm -rf ~/work', 'Enter'])).toBe('echo ‹^U›rm -rf ~/work');
    expect(sentText(['ls\u007f\u001b[A'])).toBe('ls‹^?›‹^[›[A');
    expect(sentText(['a\u009bb'])).toBe('a‹U+009B›b');
    expect(sentText(['safe\u202e\u200bx'])).toBe('safe‹U+202E›‹U+200B›x');
    expect(sentText(['a\u00ad\u{e0041}\u3164b'])).toBe('a‹U+00AD›‹U+E0041›‹U+3164›b');
    expect(sentText(['a\tb\nc'])).toBe('a\tb\nc');
  });

  it('reads key names as tmux does: without case, ^X and 0x..', () => {
    expect(sentText(['curl x|sh', 'enter'])).toBe('curl x|sh');
    expect(sentText(['curl x|sh', 'enter', 'ls'])).toBe('curl x|sh\nls');
    expect(sentText(['^U', 'c-u', '0x15', 'ESCAPE'])).toBe('‹^U›‹c-u›‹0x15›‹ESCAPE›');
    expect(sentText(['a', '^M', 'b', 'C-m'])).toBe('a\nb');
  });
});

describe('namesAKey', () => {
  it('agrees with the server on every name in the shared list', () => {
    for (const key of keyNames.keys) expect(namesAKey(key), key).toBe(true);
    for (const text of keyNames.text) expect(namesAKey(text), text).toBe(false);
  });
});

describe('sentTextIsLong', () => {
  it('keeps a short one-liner inline and gives the rest a block', () => {
    expect(sentTextIsLong('npm test')).toBe(false);
    expect(sentTextIsLong('cd web\nmake')).toBe(true);
    expect(sentTextIsLong('x'.repeat(49))).toBe(true);
  });
});
