/**
 * The session menu on the desktop: it moves the window's one control client
 * with `switch-client`, and the window then names the session it is on. The
 * GUI windows themselves are tauri-app-windows.test.js.
 *
 * Stack: Jest → WebdriverIO → tauri-driver (port 4444) → WebKitWebDriver → Tauri app.
 * Each test launches a fresh app on a fresh tmux session.
 */

const { createTauriTestContext } = require('./helpers/wdio-client');
const { tmuxExec } = require('../helpers/tmux-socket');
const { waitForCondition } = require('../helpers/browser');

const ctx = createTauriTestContext();
let driver = null;
let sessionName = null;

afterEach(async () => {
  await ctx.afterEachHook();
  driver = null;
  sessionName = null;
});

async function setupApp(options = {}) {
  const result = await ctx.setupApp(options);
  driver = result.driver;
  sessionName = result.sessionName;
  return result;
}

describe('Session menu', () => {
  /**
   * The session menu moves this window's client to another session
   * (`switch-client`, on the same control-mode connection). The window then
   * names the session it is on: the status line reads it and the menu marks it
   * current, so picking the first session again moves the window back (M9:
   * the state follows its own client's `%session-changed`). A tab clicked
   * there is selected in that session: the click's window is pinned to the
   * client's session (X13), which has to be the one switched to, not the one
   * the window attached to.
   */
  test('the session menu moves the window to the session picked: the status line and the menu name it, a tab clicked there is selected in it, and picking the first one moves it back', async () => {
    // Made before the app attaches: a second session of two tabs.
    const other = `switched-${Date.now().toString(36)}`;
    tmuxExec(`new-session -d -s ${other} -x 120 -y 40`);
    tmuxExec(`new-window -d -t '=${other}:'`);
    try {
      await setupApp();
      const first = sessionName;
      const currentOf = (session) =>
        tmuxExec(`display-message -p -t '=${session}:' '#{window_id}'`).trim();
      const ids = tmuxExec(`list-windows -t '=${other}:' -F '#{window_id}'`)
        .split('\n')
        .map((id) => id.trim())
        .filter((id) => id.length > 0);
      expect(ids).toHaveLength(2);

      // The user's way: the status line's session opens the menu.
      const openMenuOn = (session) =>
        waitForCondition(
          null,
          async () => {
            const row = await driver.$(`[data-session-name="${session}"]`);
            if (await row.isDisplayed().catch(() => false)) return true;
            await (await driver.$('.statusline-session')).click();
            return false;
          },
          20000,
          `the session menu to list ${session}`,
        );
      const pick = async (session) => {
        await openMenuOn(session);
        await (await driver.$(`[data-session-name="${session}"]`)).click();
      };
      const clients = () =>
        tmuxExec("list-clients -F '#{client_session}'")
          .split('\n')
          .map((n) => n.trim())
          .filter((n) => n.length > 0);
      const statusLine = async () => {
        const segment = await driver.$('.statusline-session');
        return (await segment.isDisplayed().catch(() => false)) ? segment.getText() : null;
      };
      // What the window says it is on: the status line, and the row the
      // menu marks current.
      const namesSession = async (session) => {
        await waitForCondition(
          null,
          async () => (await statusLine()) === `[${session}]`,
          15000,
          async () => `the status line to read [${session}] (it reads ${await statusLine()})`,
        );
        await openMenuOn(session);
        const marked = () =>
          driver.execute(() =>
            [...document.querySelectorAll('[data-session-name][data-current="true"]')].map((row) =>
              row.getAttribute('data-session-name'),
            ),
          );
        await waitForCondition(
          null,
          async () => {
            const rows = await marked();
            return rows.length === 1 && rows[0] === session;
          },
          10000,
          async () => `the menu to mark ${session} current (it marks ${await marked()})`,
        );
        await driver.keys('Escape');
        await waitForCondition(
          null,
          async () =>
            !(await (await driver.$(`[data-session-name="${session}"]`))
              .isDisplayed()
              .catch(() => false)),
          10000,
          'the session menu to close',
        );
      };

      await pick(other);
      await waitForCondition(
        null,
        () => clients().includes(other),
        15000,
        () => `the window's client on ${other} (clients: ${clients()})`,
      );
      await namesSession(other);
      // The tab strip is the switched-to session's.
      const shownTabs = () =>
        driver.execute(() =>
          [...document.querySelectorAll('[role="tab"][data-window-id]')].map((t) =>
            t.getAttribute('data-window-id'),
          ),
        );
      await waitForCondition(
        null,
        async () => {
          const shown = await shownTabs();
          return shown.length === ids.length && ids.every((id) => shown.includes(id));
        },
        15000,
        async () => `the tab strip to show ${ids} (it shows ${await shownTabs()})`,
      );

      const start = currentOf(other);
      const target = ids.find((id) => id !== start);
      const tab = await driver.$(`[role="tab"][data-window-id="${target}"]`);
      await tab.click();
      await waitForCondition(
        null,
        () => currentOf(other) === target,
        15000,
        () => `${other} on the clicked tab ${target} (it is on ${currentOf(other)})`,
      );
      await waitForCondition(
        null,
        async () => (await tab.getAttribute('aria-selected')) === 'true',
        15000,
        'the clicked tab drawn as the active one',
      );
      // Still named after the states the click brought: a full state named
      // the session the window attached to.
      await namesSession(other);

      // Back to the first session, the same way.
      await pick(first);
      await waitForCondition(
        null,
        () => clients().includes(first) && !clients().includes(other),
        15000,
        () => `the window's client back on ${first} (clients: ${clients()})`,
      );
      await namesSession(first);
    } finally {
      try {
        tmuxExec(`kill-session -t '=${other}'`);
      } catch {
        // Already gone.
      }
    }
  }, 180000);
});
