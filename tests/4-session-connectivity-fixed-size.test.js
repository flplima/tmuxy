/**
 * A session whose size the config fixes (`@tmuxy-size 80x24`), met by a
 * browser with room for another grid. The browser's own size once reached
 * tmux before the config had been read: every tab was resized to it and then
 * back, and every program in them drew itself again, on each page load that
 * found the session unwatched.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  openSession,
  typeInTerminal,
  pressEnter,
  waitForCondition,
  waitForTerminalText,
} = require('./helpers');
const { tmuxyCli } = require('./helpers/cli');
const { waitForMonitorGone } = require('./helpers/monitor');
const { tmuxWindow } = require('./helpers/tmux-read');
const { tmuxEnv } = require('./helpers/tmux-socket');

/** The suite's own `tmuxy.conf`, which the app applies again on every save. */
const confFile = () => path.join(tmuxEnv().XDG_CONFIG_HOME, 'tmuxy', 'tmuxy.conf');

describeE2E('Scenario 14: A session with a fixed size', {}, (ctx) => {
  let conf = '';
  let dir = '';

  beforeAll(() => {
    conf = fs.readFileSync(confFile(), 'utf8');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-fixed-size-'));
  }, ctx.hookTimeout);

  afterEach(() => fs.writeFileSync(confFile(), conf), ctx.hookTimeout);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }), ctx.hookTimeout);

  test('a program in another tab → the page left until the server lets go of tmux → opened again → the program was told of no resize', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    const session = ctx.session.name;
    const { activeTabId: tab, activePaneId: here } = await page.evaluate(() => window.app.view());

    // A program that writes down the columns it has each time it is resized.
    const log = path.join(dir, 'resizes');
    const script = path.join(dir, 'watch-size.sh');
    fs.writeFileSync(log, '');
    fs.writeFileSync(
      script,
      `trap 'stty size | cut -d" " -f2 >> "${log}"' WINCH\necho WATCHING\nwhile :; do sleep 0.1; done\n`,
    );
    await typeInTerminal(page, `sh ${script}`);
    await pressEnter(page);
    await waitForTerminalText(page, 'WATCHING');
    const resizes = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number);
    const fixedAt = async (cols, rows) => {
      fs.writeFileSync(confFile(), `${conf}\nset -g @tmuxy-size ${cols}x${rows}\n`);
      await waitForCondition(
        page,
        () => tmuxWindow(tab).width === cols && resizes().at(-1) === cols,
        20000,
        () => `the program to be told of ${cols} columns (told: ${resizes()})`,
      );
    };

    // Another tab current: a monitor attaching sizes the current one itself.
    tmuxyCli(['tab', 'create'], { TMUX_PANE: here });
    await waitForCondition(
      page,
      () => page.evaluate((id) => window.app.view().activeTabId !== id, tab),
      15000,
      'the new tab current',
    );
    await fixedAt(80, 24);

    await page.goto('about:blank');
    await waitForMonitorGone(session, 30000);
    const before = resizes().length;
    await openSession(page, session);

    // The next resize the program hears of is the one the config makes now.
    await fixedAt(90, 24);
    expect(resizes().slice(before)).toEqual([90]);
  }, 120000);
});
