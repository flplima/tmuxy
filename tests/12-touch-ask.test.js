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
const { showKeyboard, hideKeyboard } = require('./helpers/keyboard-mock');

/** About an iPhone keyboard's height, with its suggestions bar. */
const KEYBOARD_PX = 380;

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
    /** Ask `question` in the active pane's shell, and wait for its buttons on screen. */
    const ask = async (tag, question = 'Deploy?') => {
      const keyboardKey = await keyRowCentre(ctx.page, '⌨');
      const keyboardUp = () => ctx.page.evaluate(() => document.activeElement?.tagName === 'INPUT');
      if (!(await keyboardUp())) {
        await ctx.page.touchscreen.tap(keyboardKey.x, keyboardKey.y);
        await waitForCondition(ctx.page, keyboardUp, 5000, 'the ⌨ key to open the keyboard');
      }
      await typeOnVirtualKeyboard(
        ctx.page,
        `a=$(${TMUXY_CLI} pane ask "${question}" --choice yes --choice no); echo "${tag}=[$a]"`,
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

    test('a long question with four answers has every answer on screen, over the terminal’s room, and gives it back', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const terminalHeight = async () => {
        const box = await boxOf(ctx.page, '.phone-pty');
        return box.bottom - box.top;
      };
      const before = await terminalHeight();
      const rows = () => ctx.page.evaluate(() => window.app?.view().askedRows);
      const rowsBefore = await rows();

      const question =
        'The tests pass on both systems, the release notes still name the last version and two guides link to a page that moved. What should happen before the release is tagged?';
      const answers = ['fix both', 'fix the notes', 'tag it now', 'wait for me'];
      await typeOnVirtualKeyboard(
        ctx.page,
        `a=$(${TMUXY_CLI} pane ask "${question}" ${answers.map((a) => `--choice "${a}"`).join(' ')}); echo "long=[$a]"`,
      );
      await ctx.page.keyboard.press('Enter');

      /** The answers whose whole button is the topmost thing where it is drawn. */
      const inView = () =>
        ctx.page.evaluate(() =>
          [...document.querySelectorAll('[data-testid="phone-bottom"] [data-ask-choice]')]
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return [r.top + 2, r.bottom - 2].every((y) =>
                b.contains(document.elementFromPoint(r.left + r.width / 2, y)),
              );
            })
            .map((b) => b.textContent),
        );
      const wanted = answers.map((a, i) => `${i + 1}.${a}`);
      await waitForCondition(
        ctx.page,
        async () => (await inView()).join() === wanted.join(),
        20000,
        async () => `every answer whole on screen (whole: ${await inView()})`,
      );
      await waitForCondition(
        ctx.page,
        async () => (await rows()) === rowsBefore,
        5000,
        async () => `the rows asked of tmux to stay ${rowsBefore} (now ${await rows()})`,
      );

      const last = (await seenChoices(ctx.page))[3];
      await ctx.page.touchscreen.tap(last.x, last.y);
      await waitForTerminalText(ctx.page, 'long=[wait for me]', 20000, { notOnLineWith: 'echo' });
      await waitForCondition(
        ctx.page,
        async () => Math.abs((await terminalHeight()) - before) <= 1,
        5000,
        'the terminal to have its height back',
      );
    }, 120000);

    // Enter on the phone keyboard answers the question, so with the keyboard
    // over the page the question and both its buttons are still in view.
    test('with the keyboard up, a question and its buttons are on screen above it, and Enter takes the one shown', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const asked = 'a question that is long enough to wrap onto a second line of the phone';
      await ask('covered', asked);
      try {
        await showKeyboard(ctx.page, KEYBOARD_PX);
        const visibleBottom = PHONE.height - KEYBOARD_PX;
        /** What of the question is cut off, by the keyboard, the keys or its own sheet. */
        const hidden = () =>
          ctx.page.evaluate((bottom) => {
            const sheet = document.querySelector('[data-testid="phone-bottom"] [data-pane-ask]');
            if (!sheet) return ['the question'];
            const parts = {
              prompt: sheet.querySelector('.ask-overlay-prompt'),
              yes: sheet.querySelector('[data-ask-choice="0"]'),
              no: sheet.querySelector('[data-ask-choice="1"]'),
            };
            return Object.keys(parts).filter((name) => {
              const r = parts[name].getBoundingClientRect();
              if (r.height < 20 || r.bottom > bottom) return true;
              return [r.top + 2, r.bottom - 2].some((y) => {
                const top = document.elementFromPoint(r.left + r.width / 2, y);
                return !parts[name].contains(top);
              });
            });
          }, visibleBottom);
        await waitForCondition(
          ctx.page,
          async () => (await hidden()).length === 0,
          5000,
          async () => `the question above the keyboard (cut off: ${await hidden()})`,
        );
        const keys = await keyRowCentre(ctx.page, '⏎');
        expect(keys.y).toBeLessThan(visibleBottom);

        await ctx.page.keyboard.press('Enter');
        await waitForCondition(
          ctx.page,
          () => questionGone(ctx.page),
          10000,
          'the answered question to leave the screen',
        );
        // The terminal is back above the keys, with the answer in it.
        await waitForTerminalText(ctx.page, 'covered=[yes]', 20000, { notOnLineWith: 'echo' });
        const terminal = await boxOf(ctx.page, '.phone-pty');
        expect(terminal.bottom - terminal.top).toBeGreaterThan(100);
      } finally {
        await hideKeyboard(ctx.page);
      }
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
