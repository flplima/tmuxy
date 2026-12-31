/**
 * A tab an older tmuxy had stacked, met by one whose stack is a plugin's: the
 * rows it folded are opened once, and the app says where stacks went.
 */

const {
  describeE2E,
  splitPaneKeyboard,
  waitForPaneCount,
  waitForCondition,
  tmuxRunAsOperator,
} = require('./helpers');
const { openSession } = require('./helpers/e2e-context');
const { firstLevelRows } = require('./helpers/layout');
const { waitForMonitorGone } = require('./helpers/monitor');
const { settled } = require('./helpers/wait');

describeE2E('Scenario: a tab stacked by an older tmuxy', {}, (ctx) => {
  test('three rows folded and tagged with no server attached → the page opened → its rows are even, every pane open and none lost, the old tag gone → one notice says stacked panes are a plugin', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    const { name } = ctx.session;
    for (const count of [2, 3]) {
      await splitPaneKeyboard(page, 'horizontal');
      await waitForPaneCount(page, count);
    }
    const read = async (command) => String(await ctx.session.runCommand(command)).trim();
    const ids = () => read(`list-panes -t ${name} -F '#{pane_id}'`);
    const rows = async () =>
      firstLevelRows(await read(`display-message -p -t ${name} '#{window_layout}'`));
    const tag = () => read(`show-options -wqv -t ${name}: @tmuxy-collapsible`);
    const before = await ids();

    // What the old version leaves behind: the option, and a line for each
    // folded row.
    await page.goto('about:blank');
    await waitForMonitorGone(name, 30000);
    const [first, second] = before.split('\n');
    tmuxRunAsOperator(`resize-pane -t ${first} -y 1`);
    tmuxRunAsOperator(`resize-pane -t ${second} -y 1`);
    tmuxRunAsOperator(`set-option -w -t ${first} @tmuxy-collapsible 1`);
    const folded = await rows();
    expect(folded[2]).toBeGreaterThan(5 * folded[1]);

    await openSession(page, name);
    const drawn = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.pane-layout-item[data-pane-id] .terminal-container')].map(
          (el) => Math.round(el.getBoundingClientRect().height),
        ),
      );
    await waitForCondition(
      page,
      async () => {
        const heights = await rows();
        const seen = await drawn();
        return (
          (await ids()) === before &&
          (await tag()) === '' &&
          Math.max(...heights) - Math.min(...heights) <= 2 &&
          seen.length === 3 &&
          Math.min(...seen) > Math.max(...seen) / 2
        );
      },
      15000,
      async () =>
        `three even rows of the same panes, untagged (tmux ${await rows()}, drawn ${await drawn()}, tag '${await tag()}')`,
    );

    const notices = await settled(
      () => page.getByText('Stacked panes are now a plugin').filter({ visible: true }).count(),
      { what: 'the notice on screen', stableFor: 1000 },
    );
    expect(notices).toBe(1);
  }, 120000);
});
