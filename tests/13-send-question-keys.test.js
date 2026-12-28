/**
 * What the send question shows: it is the user's informed yes to exactly
 * what is typed, so keys that would draw as nothing are refused before it is
 * put up, and key names and hidden characters are shown as marks.
 */

const { TMUXY_CLI, describeE2E, waitForTerminalText } = require('./helpers');
const {
  typeCommand,
  screenOf,
  waitForAskOverlay,
  waitForNoAskOverlay,
  twoShells,
} = require('./helpers/send-question');
const { settled } = require('./helpers/wait');

/** What the target pane shows once it holds still. */
const settledScreen = (page, paneId) =>
  settled(() => screenOf(page, paneId), { what: `the screen of ${paneId}` });

describeE2E(
  'Scenario: the send question shows what is typed',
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

  
});
      expect(await settledScreen(page, there)).not.toContain('escaped-sent');
    }, 180000);
  },
);
