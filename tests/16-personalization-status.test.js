/**
 * The status line as areas (docs/CUSTOMIZATION.md): a `ui.toml` in the
 * config dir adds a `text` item tmux expands for the active pane, an `exec`
 * item that runs a script from the config dir, and a pushed item `tmuxy ui
 * set` fills, and hides the host. Each one is drawn inside the status line.
 * A server with scratch config, data and state dirs of its own is what makes
 * the files safe to write.
 */

const fs = require('fs');
const path = require('path');
const { describeE2E, openSession, waitForCondition } = require('./helpers');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  tmuxyCli,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { tmuxExec } = require('./helpers/tmux-socket');

const UI_TOML = `
[areas."status.right"]
hide = ["core.status.host"]
add = [
  { id = "user.cmd", first = true },
  { id = "user.script", after = "user.cmd" },
  { id = "user.build", after = "user.script" },
]

[items."user.cmd"]
kind = "text"
text = "cmd:#{pane_current_command}"

[items."user.script"]
kind = "exec"
exec = ["./e2e-status.sh"]
interval = 1

[items."user.build"]
kind = "text"
`;

const SCRIPT = `#!/bin/sh
printf '{"text": "from-script", "class": "ok"}\\n'
`;

/** The item `id` as drawn: its text, class and whether its box is inside the status line. */
const itemInBar = (page, id) =>
  page.evaluate((itemId) => {
    const bar = document.querySelector('[data-testid="tmux-status-bar"]');
    const el = document.querySelector(`[data-item="${itemId}"]`);
    if (!bar || !el) return null;
    const b = bar.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const inside =
      r.width > 0 &&
      r.height > 0 &&
      r.left >= b.left &&
      r.right <= b.right &&
      r.top >= b.top &&
      r.bottom <= b.bottom;
    return { text: el.textContent, cls: el.getAttribute('data-class'), inside };
  }, id);

/** Wait until item `id` is drawn inside the line with `text`; what it showed then. */
async function waitForItem(page, id, text) {
  let seen = null;
  await waitForCondition(
    page,
    async () => {
      seen = await itemInBar(page, id);
      return seen !== null && seen.inside && seen.text === text;
    },
    20000,
    `the status item ${id} to show "${text}" inside the line (last: ${JSON.stringify(seen)})`,
  );
  return seen;
}

describeE2E('Scenario 31c: the status line from ui.toml', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('ui.toml adds text, exec and pushed items and hides the host; ui set fills one', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitForCondition(
      page,
      async () => (await itemInBar(page, 'core.status.host'))?.inside === true,
      10000,
      'the host to be in the status line by default',
    );

    const script = path.join(CONFIG_DIR, 'e2e-status.sh');
    fs.writeFileSync(script, SCRIPT, { mode: 0o755 });
    fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), UI_TOML);

    // What tmux itself says the active pane runs, read beside the app.
    const running = tmuxExec(
      `display-message -t ${ctx.session.name} -p "#{pane_current_command}"`,
    ).trim();
    const command = await waitForItem(page, 'user.cmd', `cmd:${running}`);
    expect(command.inside).toBe(true);
    const ran = await waitForItem(page, 'user.script', 'from-script');
    expect(ran.cls).toBe('ok');
    await waitForCondition(
      page,
      async () => (await itemInBar(page, 'core.status.host')) === null,
      10000,
      'the host to leave the status line',
    );

    tmuxyCli('ui', 'set', 'user.build', '--text', 'build-green', '--class', 'ok');
    const pushed = await waitForItem(page, 'user.build', 'build-green');
    expect(pushed.cls).toBe('ok');
    tmuxyCli('ui', 'set', 'user.build', '--text', 'build-red', '--class', 'error');
    expect((await waitForItem(page, 'user.build', 'build-red')).cls).toBe('error');

    const explained = JSON.parse(tmuxyCli('ui', 'explain', '--json'));
    const row = explained.find((r) => r.id === 'user.script');
    expect(row.kind).toBe('exec');
    expect(row.source).toBe('ui.toml');
    expect(row.runs).toBeGreaterThan(0);
  });
});
