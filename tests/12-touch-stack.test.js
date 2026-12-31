/**
 * A tap on a folded card of a stacked tab opens its pane, as a click does:
 * the card is drawn, and hit, in the box its layout's look gives it
 * (domain/paneLook.ts), a row or so tall on a phone.
 */

const { PHONE, phoneContext, waitForPhoneGrid } = require('./helpers/phone');
const {
  describeE2E,
  sendPrefixCommand,
  waitForPaneCount,
  waitForCondition,
} = require('./helpers/layout-helpers');
const { tmuxPanes } = require('./helpers/tmux-read');
const { settled } = require('./helpers/wait');

describeE2E(
  'Phone width (390px) with a touchscreen: a stacked tab',
  { context: phoneContext(PHONE) },
  (ctx) => {
    test('two rows stacked → a tap on the folded card → its pane opens, and the one that was open is the card', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const page = ctx.page;
      const shown = () => page.evaluate(() => window.app?.view().activePaneId);

      const first = await shown();
      await sendPrefixCommand(page, 'p');
      await page.keyboard.press('s');
      await waitForPaneCount(page, 2);

      /** The card on screen: its pane, its box, and what a tap on its header line reaches. */
      const card = () =>
        page.evaluate(() => {
          const cards = [...document.querySelectorAll('.pane-layout-item.pane-stack-card')];
          if (cards.length !== 1) return null;
          const r = cards[0].getBoundingClientRect();
          const at = { x: r.left + r.width / 2, y: r.top + r.height / 4 };
          const hit = document.elementFromPoint(at.x, at.y);
          return {
            pane: cards[0].dataset.paneId,
            at,
            height: r.height,
            onScreen: r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0,
            hit: hit?.closest('.pane-layout-item')?.dataset.paneId ?? null,
          };
        });
      const before = await settled(card, { what: 'the folded card at rest' });
      expect(before).toMatchObject({ pane: first, onScreen: true, hit: first });

      await page.touchscreen.tap(before.at.x, before.at.y);
      const heightOf = (id) => tmuxPanes(id, { session: true }).find((p) => p.id === id)?.height;
      let after = null;
      await waitForCondition(
        page,
        async () => {
          after = await card();
          // The pane that opens passes over the new card's place on its way.
          const turned = after !== null && after.pane !== first && after.hit === after.pane;
          return turned && (await shown()) === first;
        },
        15000,
        () =>
          `${first} open and the other pane folded, under the finger (card: ${JSON.stringify(after)})`,
      );
      expect(heightOf(first)).toBeGreaterThan(1);
    }, 90000);
  },
);
