/**
 * What the send question shows and when it takes keys: it is the user's
 * informed yes to exactly what is typed, so keys that would draw as nothing
 * are refused before it is put up, key names are shown as keys, and an Enter
 * already on its way when it appears (or one held down) is no yes.
 */

const { TMUXY_CLI, describeE2E, waitForTerminalText } = require('./helpers');
const {
  typeCommand,
  screenOf,
  waitForAskOverlay,
  waitForNoAskOverlay,
  watchAskArming,
  askArming,
  heldEnter,
  twoShells,
} = require('./helpers/send-question');
const { settled } = require('./helpers/wait');

/** What the target pane shows once it holds still. */
const settledScreen = (page, paneId) =>
  settled(() => screenOf(page, paneId), { what: `the screen of ${paneId}` });

describeE2E(
  'Scenario: the send question shows what is typed and takes no stray Enter',
  {},
  (ctx) => {
    const twoPanes = () => twoShells(ctx);

    // A control byte draws as nothing: `echo <Ctrl-U>rm -rf x` would read as an
    // echo while the shell, its line erased, ran `rm`.
    test('keys holding a control character are refused, and the question shows key names and hidden characters as marks', async () => {
      const { page } = ctx;
      const { here, there } = await twoPanes();
      const senderScope = `[data-pane-id="${here}"]`;

      await typeCommand(
        page,
        here,
        `${TMUXY_CLI} pane send -t ${there} $'echo ctl-hidden \\x15rm -rf /tmp/tmuxy-e2e-ctl' Enter; echo "ctl=$?"`,
      );
      await waitForTerminalText(page, 'control character U+0015', 20000, { scope: senderScope });
      await waitForTerminalText(page, 'ctl=2', 15000, {
        scope: senderScope,
        notOnLineWith: 'echo',
      });
      expect(
        await settled(async () => (await page.$(`[data-pane-ask="${there}"]`)) === null, {
          what: 'whether a question is drawn',
        }),
      ).toBe(true);
      expect(await settledScreen(page, there)).not.toContain('tmuxy-e2e-ctl');

      // A key name in any case is a key, and a bidi override is a mark.
      await typeCommand(
        page,
        here,
        `${TMUXY_CLI} pane send -t ${there} 'echo shown-one' c-u $'echo shown\\u202etwo' enter`,
      );
      const overlay = await waitForAskOverlay(page, there, here);
      expect(overlay.questions.join(' ')).toContain('echo shown-one‹c-u›echo shown‹U+202E›two');
      await page.click(`[data-pane-ask="${there}"] [data-ask-choice="no"]`);
      await waitForNoAskOverlay(page, there);
      expect(await settledScreen(page, there)).not.toContain('shown-one');
    }, 120000);

    // The user is typing in a pane when a question appears over it: the Enter
    // already on its way, or one held down, must not be the yes.
    test('a question that appears as the user types takes no Enter at first, nor a held one, and Yes stays the answer Enter gives', async () => {
      const { page } = ctx;
      const { here, there } = await twoPanes();
      const targetScope = `[data-pane-id="${there}"]`;

      // The send waits a moment, so the user is in the target pane, at its
      // keyboard, when the question lands.
      await typeCommand(
        page,
        here,
        `sleep 4; ${TMUXY_CLI} pane send -t ${there} 'echo armed-sent' Enter`,
      );
      await page.click(`${targetScope} [role="log"]`);
      await watchAskArming(page, there);
      await askArming(page);
      // The Enter the user was about to press lands just after the question.
      await page.keyboard.press('Enter');
      const early = await askArming(page);
      expect(early.firstArmed).toBe('false');
      const enter = early.enters.at(-1);
      expect(enter.at).toBeGreaterThan(early.insertedAt);
      if (early.armedAt !== null && enter.at >= early.armedAt) {
        throw new Error(
          `the harness pressed Enter ${Math.round(enter.at - early.insertedAt)}ms after the question was drawn, past its window`,
        );
      }

      // Not answered: still up, nothing sent, Yes still highlighted, and the
      // window closes by itself. Its 400 ms run from the model update, a
      // little before the overlay is drawn, so the page sees a bit less.
      let overlay = await waitForAskOverlay(page, there, here);
      expect(overlay.selected).toBe('yes');
      const armed = await page.evaluate(() => window.__askArming);
      expect(armed.armedAt - armed.insertedAt).toBeGreaterThanOrEqual(200);
      expect(await settledScreen(page, there)).not.toContain('armed-sent');

      // A held Enter answers nothing either.
      await heldEnter(page);
      overlay = await waitForAskOverlay(page, there, here);
      const last = await settled(() => page.evaluate(() => window.__askArming.enters.at(-1)), {
        what: 'the last Enter the page saw',
      });
      expect(last.repeat).toBe(true);
      expect(await settledScreen(page, there)).not.toContain('armed-sent');

      // A fresh Enter now is the yes.
      await page.keyboard.press('Enter');
      await waitForNoAskOverlay(page, there);
      await waitForTerminalText(page, 'armed-sent', 20000, {
        scope: targetScope,
        notOnLineWith: 'echo armed',
      });

      // Escape declines at once, window or not.
      await typeCommand(
        page,
        here,
        `sleep 4; ${TMUXY_CLI} pane send -t ${there} 'echo escaped-sent' Enter; echo "esc=$?"`,
      );
      await page.click(`${targetScope} [role="log"]`);
      await watchAskArming(page, there);
      await askArming(page);
      await page.keyboard.press('Escape');
      await waitForNoAskOverlay(page, there);
      await waitForTerminalText(page, 'esc=1', 20000, {
        scope: `[data-pane-id="${here}"]`,
        notOnLineWith: 'echo',
      });
      expect(await settledScreen(page, there)).not.toContain('escaped-sent');
    }, 180000);
  },
);
