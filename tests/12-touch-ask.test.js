/**
 * A pane question (`tmuxy pane ask`), answered on a phone.
 *
 * In portrait phone layout the active pane's question moves into the bottom
 * sheet (components/phone/PhoneAskSheet.tsx) with thumb-sized buttons under
 * the terminal instead of cramped inside the shrunk 80-col pane. A tap on a
 * choice answers it, and typing a digit + Enter on the phone keyboard also
 * answers without leaking input to the shell underneath.
 *
 * As in the other touch suites, every assertion is about what is on screen.
 */

const {
  PHONE,
  phoneContext,
  typeOnVirtualKeyboard,
  keyRowCentre,
  boxOf,
  waitForPhoneGrid,
} = require('./helpers/phone');
const {
  TMUXY_CLI,
  describeE2E,
  getTerminalText,
  waitForTerminalText,
  waitForCondition,
} = require('./helpers');

/** The question's buttons in the phone bottom sheet, with their boxes, once visible. */
const seenChoices = (page) =>
  page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="phone-bottom"] [data-pane-ask]');
    if (!sheet) return null;
    return [...sheet.querySelectorAll('[data-ask-choice]')].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        text: b.textContent,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        width: r.width,
        height: r.height,
      };
    });
  });

const questionGone = (page) =>
  page.evaluate(() => {
    const bottom = document.querySelector('[data-testid="phone-bottom"]');
    return (
      !document.querySelector('[data-pane-ask]') && bottom?.getAttribute('data-view') !== 'ask'
    );
  });

describeE2E(
  'Phone width (390px) with a touchscreen: a question in the bottom sheet',
  { context: phoneContext(PHONE) },
  (ctx) => {
    /** Ask "Deploy?" in the active pane's shell, and wait for its buttons on screen. */
    const ask = async (tag) => {
      const keyboardKey = await keyRowCentre(ctx.page, '⌨');
      const keyboardUp = () => ctx.page.evaluate(() => document.activeElement?.tagName === 'INPUT');
      if (!(await keyboardUp())) {
        await ctx.page.touchscreen.tap(keyboardKey.x, keyboardKey.y);
        await waitForCondition(ctx.page, keyboardUp, 5000, 'the ⌨ key to open the keyboard');
      }
      await typeOnVirtualKeyboard(
        ctx.page,
        `a=$(${TMUXY_CLI} pane ask "Deploy?" --choice yes --choice no); echo "${tag}=[$a]"`,
      );
      await ctx.page.keyboard.press('Enter');
      return waitForCondition(
        ctx.page,
        async () => {
          const choices = await seenChoices(ctx.page);
          return choices?.length === 2 && choices.every((c) => c.width > 20 && c.height >= 44)
            ? choices
            : null;
        },
        20000,
        async () =>
          `the question and its two thumb-sized choices in the bottom sheet (the pane shows ${JSON.stringify(
            (await getTerminalText(ctx.page)).slice(-400),
          )})`,
      );
    };

    test('a tap on a choice in the bottom sheet answers the question, and the script prints it', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);

      const choices = await ask('tapped');
      expect(choices.map((c) => c.text)).toEqual(['1.yes', '2.no']);
      const bottom = await boxOf(ctx.page, '[data-testid="phone-bottom"]');
      const inPane = await ctx.page.evaluate(
        () => !!document.querySelector('.pane-active [data-pane-ask]'),
      );
      expect(inPane).toBe(false);
      for (const c of choices) {
        expect(c.y).toBeGreaterThan(bottom.top);
        expect(c.y).toBeLessThan(bottom.bottom);
        expect(c.height).toBeGreaterThanOrEqual(44);
      }

      // A finger on "2. no" in the bottom sheet answers the question.
      await ctx.page.touchscreen.tap(choices[1].x, choices[1].y);
      await waitForCondition(
        ctx.page,
        () => questionGone(ctx.page),
        10000,
        'the tapped question to leave the bottom sheet',
      );
      await waitForTerminalText(ctx.page, 'tapped=[no]', 20000, { notOnLineWith: 'echo' });
    }, 120000);

    // A phone's keyboard types into the hidden input, and its letters arrive
    // as text (`input` events), with no keydown the question could claim.
    test('a digit typed on the phone keyboard picks a choice, Enter takes it, and nothing typed reaches the shell', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);

      await ask('typed');
      const selected = () =>
        ctx.page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '[data-testid="phone-bottom"] .ask-overlay-choice-selected',
            ),
          ].map((b) => b.textContent),
        );
      expect(await selected()).toEqual(['1.yes']);

      // The text the keyboard types, as it types it: no keydown before it.
      await ctx.page.keyboard.insertText('2');
      await waitForCondition(
        ctx.page,
        async () => (await selected()).join() === '2.no',
        5000,
        async () => `"2" to highlight the second choice (highlighted: ${await selected()})`,
      );
      await ctx.page.keyboard.press('Enter');
      await waitForCondition(
        ctx.page,
        () => questionGone(ctx.page),
        10000,
        'the answered question to leave the screen',
      );
      await waitForTerminalText(ctx.page, 'typed=[no]', 20000, { notOnLineWith: 'echo' });

      // The "2" went to the question, not into the shell's input waiting
      // behind it: the next line typed runs as typed.
      await typeOnVirtualKeyboard(ctx.page, 'echo AFTER_THE_QUESTION');
      await ctx.page.keyboard.press('Enter');
      await waitForTerminalText(ctx.page, 'AFTER_THE_QUESTION', 20000, { notOnLineWith: 'echo' });
      expect(await getTerminalText(ctx.page)).not.toContain('2echo');
    }, 120000);
  },
);
