/**
 * Input & Interaction E2E Tests (International Input: dead keys, macOS Option,
 * AltGr and IME composition)
 */

const {
  describeE2E,
  focusTerminal,
  getTerminalText,
  typeInTerminal,
  typeComposedChar,
  typeComposedText,
  pressEnter,
  waitForCondition,
} = require('./helpers');
const { tmuxSideOfSession } = require('./helpers/tmux-side');

// ==================== Scenario 2c: International Input ====================

describeE2E('Scenario 2c: International Input', {}, (ctx) => {
  test('dead-key, Option, AltGr and IME characters reach the shell as text', async () => {
    await ctx.setupPage();
    await focusTerminal(ctx.page);

    // Three of the four ways a keyboard produces a character arrive wearing
    // flags that read like a command chord (keyCode 229, altKey, ctrl+alt).
    // Forwarded as tmux key names they become ESC-prefixed meta sequences the
    // shell throws away — which is what made diacritics untypable.
    const marker = `INTL${Date.now()}`;
    // Option also reaches ASCII on some layouts (Turkish-Q's Option+Q = @,
    // German's Option+7 = |, Option+5 = [): the same flags as an Alt chord,
    // told apart only by the character not being the key's own.
    const optionAscii = [
      ['@', 'KeyQ'],
      ['|', 'Digit7'],
      ['[', 'Digit5'],
    ];
    const payload = `áéõñçø${optionAscii.map(([ch]) => ch).join('')}@€日本語`;

    // Quoted: `|` and `[` are shell syntax, and the line must echo verbatim.
    await typeInTerminal(ctx.page, `echo '${marker}`);
    for (const ch of 'áéõñ') await typeComposedChar(ctx.page, ch, 'dead');
    for (const ch of 'çø') await typeComposedChar(ctx.page, ch, 'option');
    for (const [ch, code] of optionAscii) await typeComposedChar(ctx.page, ch, 'option', code);
    for (const ch of '@€') await typeComposedChar(ctx.page, ch, 'altgr');
    await typeComposedText(ctx.page, '日本語');
    await typeInTerminal(ctx.page, "'");
    await pressEnter(ctx.page);

    // Echoed back by bash, so the assertion is on bytes the PROGRAM received
    // through real tmux — not merely on what was painted while typing. Two
    // occurrences: the command line, then echo's output.
    //
    // Wide CJK glyphs are rendered with the blank continuation cell tmux emits
    // beside them, so the row reads "日 本 語"; compare with whitespace stripped.
    const squash = (s) => s.replace(/\s+/g, '');
    const expected = squash(`${marker}${payload}`);
    await waitForCondition(
      ctx.page,
      async () => squash(await getTerminalText(ctx.page)).split(expected).length - 1 >= 2,
      20000,
      // CI has lost this twice with nothing to go on: show what the client
      // drew and what tmux holds, a delivery fault apart from a drawing one.
      async () =>
        `the composed text to be on screen twice: typed, then echoed. Client screen: ` +
        `${JSON.stringify((await getTerminalText(ctx.page)).trim().slice(-300))}\n` +
        (await tmuxSideOfSession(ctx.page)),
    );
  }, 90000);

  test("a Mac Option chord on the key's own letter still reaches the program as Meta", async () => {
    await ctx.setupPage();
    await focusTerminal(ctx.page);

    // Option+Q that yields `q` itself is the chord, not a character: the
    // program reads ESC q, which `cat -v` prints as ^[q.
    const marker = `META${Date.now()}`;
    await typeInTerminal(ctx.page, `echo ${marker}; cat -v`);
    await pressEnter(ctx.page);
    await waitForCondition(
      ctx.page,
      async () => (await getTerminalText(ctx.page)).split(marker).length - 1 >= 2,
      10000,
      'cat -v to start',
    );
    await typeComposedChar(ctx.page, 'q', 'option', 'KeyQ');
    await pressEnter(ctx.page);

    // Twice: the tty's echo of the typed line, then cat's own output.
    await waitForCondition(
      ctx.page,
      async () => (await getTerminalText(ctx.page)).split('^[q').length - 1 >= 2,
      10000,
      async () =>
        `^[q on screen twice. Client screen: ` +
        `${JSON.stringify((await getTerminalText(ctx.page)).trim().slice(-300))}`,
    );
    await ctx.page.keyboard.press('Control+c');
  }, 60000);
});
