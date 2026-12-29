/**
 * `tmuxy pane report`: a program in a pane says what it did, and whoever
 * started it reads that back, through the CLI against a real tmux.
 */

const { describeE2E, waitForShellPrompt, waitForCondition } = require('./helpers');
const { tmuxyCli, tmuxyCliAsync, TMUXY_CLI } = require('./helpers/cli');

describeE2E('Scenario: a program reports to whoever started its pane', {}, (ctx) => {
  test("a pane's report is read by its label from another pane, and only the pane itself writes it", async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const caller = await page.evaluate(() => window.app?.view().activePaneId);
    const said = "fixed 3 of 3: it's #{done}";
    let child = null;
    try {
      // The child writes its report from inside its own pane, as an agent
      // told to `tmuxy pane report` when done would.
      child = JSON.parse(
        tmuxyCli(
          ['pane', 'run', '--label', 'reporter', '--focus=false', '--json', '--'].concat([
            'bash',
            '-c',
            `"${TMUXY_CLI}" pane report "$1"; exec sleep 600`,
            '_',
            said,
          ]),
          { TMUX_PANE: caller },
        ),
      ).paneId;
      const report = await waitForCondition(
        page,
        () => {
          try {
            return tmuxyCli(['pane', 'report', '-t', 'reporter']);
          } catch {
            return null;
          }
        },
        20000,
        'the child to write its report',
      );
      expect(report.trim()).toBe(said);
      const read = JSON.parse(tmuxyCli(['pane', 'report', '-t', 'reporter', '--json']));
      expect(read).toMatchObject({ ok: true, paneId: child, report: said });
      expect(typeof read.at).toBe('number');

      // A report is its own pane's: a process outside it cannot write one
      // by naming the pane, and -t only reads.
      const forged = await tmuxyCliAsync(['pane', 'report', 'forged'], { TMUX_PANE: child });
      expect(forged.code).toBe(1);
      const written = await tmuxyCliAsync(['pane', 'report', '-t', 'reporter', 'forged']);
      expect(written.code).toBe(2);
      expect(tmuxyCli(['pane', 'report', '-t', 'reporter']).trim()).toBe(said);

      const none = await tmuxyCliAsync(['pane', 'report', '-t', caller]);
      expect(none.code).toBe(1);
      expect(none.stderr).toContain('has no report');
    } finally {
      if (child) {
        try {
          tmuxyCli(['pane', 'kill', child]);
        } catch {
          // Already gone.
        }
      }
    }
  }, 120000);
});
