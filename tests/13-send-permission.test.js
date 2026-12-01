/**
 * `tmuxy pane send -t` into another pane — the keys go once the user allows it.
 *
 * The whole round trip, through the real chain: the CLI typed into a real
 * shell, the `@tmuxy-ask` option on a real tmux server, the question drawn
 * over the target pane, the answer given from the keyboard in the SENDING
 * pane or by a click, and the keys finally landing in the target (or not).
 *
 * This is the shape of the use case the permission exists for: an agent runs
 * in one pane and types into the pane beside it; the user reads what it wants
 * to send and allows it without leaving the agent's pane.
 */

const {
  TMUXY_CLI,
  describeE2E,
  typeInTerminal,
  pressEnter,
  waitForTerminalText,
  waitForShellPrompt,
  splitPaneKeyboard,
  waitForPaneCount,
  waitForCondition,
  paneHeaderMark: headerMark,
  paneHeaderTitle: headerTitle,
} = require('./helpers');
const { tmuxPane, tmuxPanes } = require('./helpers/tmux-read');
const { tmuxEnv } = require('./helpers/tmux-socket');
const fs = require('fs');
const path = require('path');

/** `permissions.json` in the suite's own config directory, never the user's. */
const PERMISSIONS_FILE = path.join(tmuxEnv().XDG_CONFIG_HOME, 'tmuxy', 'permissions.json');

/** The pane that holds the keyboard, and the other pane of the tab. */
async function panesOfTab(page) {
  const here = await page.evaluate(() => window.app.view().activePaneId);
  const inTab = tmuxPanes(tmuxPane(here).windowId);
  return { here, there: inTab.find((p) => p.id !== here)?.id ?? null };
}

/** Run a command line in a pane, giving it the keyboard first. */
async function typeCommand(page, paneId, line) {
  await typeInTerminal(page, line, { target: `[data-pane-id="${paneId}"] [role="log"]` });
  await pressEnter(page);
}

/** What a pane's terminal shows. */
async function screenOf(page, paneId) {
  return page.evaluate(
    (id) => document.querySelector(`[data-pane-id="${id}"] [role="log"]`)?.textContent ?? '',
    paneId,
  );
}

/**
 * The question drawn over a pane, once it is really on screen: in the DOM is
 * not enough — an overlay clipped to nothing is an unanswerable question.
 */
async function waitForAskOverlay(page, paneId, sendingPaneId, timeout = 20000) {
  let why = 'it never appeared';
  return waitForCondition(
    page,
    async () => {
      const seen = await page.evaluate((id) => {
        const el = document.querySelector(`[data-pane-ask="${id}"]`);
        if (!el) return null;
        const box = (sel) => {
          const r = el.querySelector(sel)?.getBoundingClientRect();
          return r ? { top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
        };
        const pane = el.getBoundingClientRect();
        return {
          selected: el.getAttribute('data-ask-selected'),
          questions: [...el.querySelectorAll('.ask-overlay-question')].map((q) => q.textContent),
          caller: el.querySelector('.ask-overlay-caller')?.textContent ?? '',
          pane: { top: pane.top, bottom: pane.bottom },
          text: box('.ask-overlay-text'),
          answers: box('.ask-overlay-choices'),
          block: box('.ask-overlay-command-block'),
          // Whether the question's scrim can blur: the pane is focused or
          // not, and the opacity its content is drawn at.
          focused: el.closest('.pane-active') !== null,
          contentOpacity: getComputedStyle(el.closest('.pane-content')).opacity,
          blur: getComputedStyle(el.querySelector('.ask-overlay-scrim')).backdropFilter,
        };
      }, paneId);
      if (seen?.text && seen.text.width >= 40 && seen.text.height >= 20) return seen;
      if (seen) why = `its text is ${seen.text?.width}x${seen.text?.height} — not readable`;
      return null;
    },
    timeout,
    // The sending pane's own screen is the only place that says WHY: a CLI
    // that refused the arguments, a shell that never found it, a question
    // still waiting on a sync. Without it the failure is just "nothing
    // appeared".
    async () =>
      `the ask overlay on ${paneId} to be visible (${why}). ` +
      `The sending pane (${sendingPaneId}) shows: ${JSON.stringify((await screenOf(page, sendingPaneId)).slice(-600))}`,
  );
}

async function waitForNoAskOverlay(page, paneId) {
  await waitForCondition(
    page,
    () => page.evaluate((id) => document.querySelector(`[data-pane-ask="${id}"]`) === null, paneId),
    15000,
    'the answered question to leave the screen',
  );
}

describeE2E('Scenario: tmuxy pane send asks before typing into another pane', {}, (ctx) => {
  /** Two shells side by side, the keyboard in the first. */
  async function twoPanes() {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    await splitPaneKeyboard(ctx.page, 'horizontal');
    await waitForPaneCount(ctx.page, 2);
    await waitForShellPrompt(ctx.page);
    const panes = await panesOfTab(ctx.page);
    expect(panes.there).toBeTruthy();
    expect(panes.here).not.toBe(panes.there);
    return panes;
  }

  test('a send into the pane beside you is allowed with Cmd+Enter, a second one declined with a click, a long one shown whole', async () => {
    const { page } = ctx;
    const { here, there } = await twoPanes();
    const targetScope = `[data-pane-id="${there}"]`;

    // 1. Allowed. Typed, not injected: the send runs in a shell, the way an
    //    agent runs it, and the whole path from that shell to the overlay is
    //    what this is about.
    // Typed at a prompt, the sender is the shell it was typed into, named
    // as its pane's header names it: not the CLI's own binary.
    const shell = tmuxPane(here).command;
    expect(shell).toBeTruthy();
    await typeCommand(page, here, `${TMUXY_CLI} pane send -t ${there} 'echo send-allowed' Enter`);
    let overlay = await waitForAskOverlay(page, there, here);
    expect(overlay.caller).toBe(shell);
    expect(overlay.questions).toEqual([`${overlay.caller} wants to send echo send-allowed.Allow?`]);
    expect(overlay.block).toBeNull();
    // Yes is highlighted before anything is touched — the same answer the
    // shortcut gives, so what the user sees and what the shortcut does agree.
    expect(overlay.selected).toBe('yes');
    // The question is over the pane beside the keyboard, an unfocused one,
    // and unfocused panes dim their content with opacity: under it the
    // scrim's blur did nothing, and the terminal showed sharp behind the
    // question. The asked pane is drawn at full opacity, so the blur holds.
    expect(overlay.focused).toBe(false);
    expect(overlay.blur).toContain('blur');
    await waitForCondition(
      page,
      async () => (await waitForAskOverlay(page, there, here)).contentOpacity === '1',
      5000,
      'the asked pane to be drawn at full opacity, so its scrim blurs',
    );
    // The pane the question is over is the one that needs the user while it
    // is up — not the sender, which is only waiting for the answer.
    await waitForCondition(
      page,
      async () => (await headerMark(page, there)) === 'needs-input',
      10000,
      'the target pane to show it needs input',
    );
    expect(await headerMark(page, here)).not.toBe('needs-input');
    // The sender's header names it as the question does while the send
    // waits: its shell, not the CLI's binary, the program in front there.
    expect(await headerTitle(page, here)).toBe(shell);
    // Nothing has been sent yet: that is the point of asking.
    expect(await screenOf(page, there)).not.toContain('send-allowed');

    // Answer from where the user already is; the keyboard never moves.
    const accelerator = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.down(accelerator);
    await page.keyboard.press('Enter');
    await page.keyboard.up(accelerator);
    await waitForNoAskOverlay(page, there);
    await waitForTerminalText(page, 'send-allowed', 20000, {
      scope: targetScope,
      notOnLineWith: 'echo send',
    });
    expect((await panesOfTab(page)).here).toBe(here);
    // The sender is free again and says what it sent; the target no longer
    // needs the user.
    await waitForTerminalText(page, `sent to ${there}`, 15000, {
      scope: `[data-pane-id="${here}"]`,
    });
    await waitForCondition(
      page,
      async () => (await headerMark(page, there)) !== 'needs-input',
      10000,
      'the target pane to stop needing the user',
    );

    // 2. Declined with a click on "2. No": nothing lands.
    await typeCommand(page, here, `${TMUXY_CLI} pane send -t ${there} 'echo send-declined' Enter`);
    await waitForAskOverlay(page, there, here);
    await page.click(`[data-pane-ask="${there}"] [data-ask-choice="no"]`);
    await waitForNoAskOverlay(page, there);
    await waitForTerminalText(page, 'nothing sent', 15000, { scope: `[data-pane-id="${here}"]` });
    expect(await screenOf(page, there)).not.toContain('send-declined');

    // 3. A long, multi-line send: its own block, scrolling, with the question
    //    and the answers still inside the pane. Each line is twice the
    //    70ch the text is capped at, so it scrolls sideways at any window size.
    await typeCommand(
      page,
      here,
      `a=(); for i in $(seq 12); do a+=("echo line-$i-of-a-long-send-$(printf %0140d 0)" Enter); done; ${TMUXY_CLI} pane send -t ${there} "\${a[@]}"`,
    );
    overlay = await waitForAskOverlay(page, there, here);
    expect(overlay.questions).toEqual([`${overlay.caller} wants to send:`, 'Allow?']);
    expect(overlay.block).not.toBeNull();
    const scroll = await page.evaluate((id) => {
      const block = document.querySelector(`[data-pane-ask="${id}"] .ask-overlay-command-block`);
      return {
        text: block.textContent,
        down: block.scrollHeight > block.clientHeight,
        across: block.scrollWidth > block.clientWidth,
      };
    }, there);
    expect(scroll.text).toContain('line-12-of-a-long-send');
    expect(scroll.down).toBe(true);
    expect(scroll.across).toBe(true);
    for (const part of [overlay.text, overlay.answers]) {
      expect(part.top).toBeGreaterThanOrEqual(overlay.pane.top);
      expect(part.bottom).toBeLessThanOrEqual(overlay.pane.bottom);
    }
    await page.click(`[data-pane-ask="${there}"] [data-ask-choice="no"]`);
    await waitForNoAskOverlay(page, there);
  }, 180000);

  // A sender killed with no chance to take its question down (SIGKILL, a
  // timeout) left it up for good, and the pane needing the user under it.
  test('a question whose sender was killed leaves the screen by itself, and the pane its state', async () => {
    const { page } = ctx;
    const { here, there } = await twoPanes();
    await typeCommand(
      page,
      here,
      `${TMUXY_CLI} pane send -t ${there} 'echo send-orphaned' Enter &`,
    );
    await waitForAskOverlay(page, there, here);
    await waitForCondition(
      page,
      async () => (await headerMark(page, there)) === 'needs-input',
      10000,
      'the target pane to show it needs input',
    );
    // The job's whole process group, the CLI's script and the verb it runs.
    await typeCommand(page, here, 'kill -KILL %1');
    await waitForNoAskOverlay(page, there);
    await waitForCondition(
      page,
      async () => (await headerMark(page, there)) !== 'needs-input',
      10000,
      'the target pane to stop needing the user',
    );
    expect(await screenOf(page, there)).not.toContain('send-orphaned');
  }, 120000);

  test('@tmuxy-send-ask off and @tmuxy-send-allow skip the question, and the target is left unread', async () => {
    const { page } = ctx;
    const { here, there } = await twoPanes();
    const targetScope = `[data-pane-id="${there}"]`;

    try {
      // Off: the keys go at once, the pane is marked unread. The switches are
      // the user's to set (tmux.conf, the command prompt); `tmuxy run`
      // refuses them, so an agent cannot turn its own question off.
      ctx.session.runAsOperator('set -g @tmuxy-send-ask off');
      await typeCommand(page, here, `${TMUXY_CLI} pane send -t ${there} 'echo sent-unasked' Enter`);
      await waitForTerminalText(page, 'sent-unasked', 20000, {
        scope: targetScope,
        notOnLineWith: 'echo sent',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
      await waitForCondition(
        page,
        async () => (await headerMark(page, there)) === 'unread',
        10000,
        'the target pane to show it has unread output',
      );

      // Looking at it reads it.
      await page.click(`${targetScope} [role="log"]`);
      await waitForCondition(
        page,
        async () => (await headerMark(page, there)) === null,
        10000,
        'the unread mark to go once the pane is in front',
      );

      // Back on, with the target on the allow list: still no question.
      ctx.session.runAsOperator('set -g @tmuxy-send-ask on');
      ctx.session.runAsOperator(`set -g @tmuxy-send-allow ${there}`);
      await typeCommand(
        page,
        here,
        `${TMUXY_CLI} pane send -t ${there} 'echo sent-allowed-list' Enter`,
      );
      await waitForTerminalText(page, 'sent-allowed-list', 20000, {
        scope: targetScope,
        notOnLineWith: 'echo sent',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
    } finally {
      // Global options outlive the test on the shared server.
      ctx.session.runAsOperator('set -gu @tmuxy-send-allow');
      ctx.session.runAsOperator('set -g @tmuxy-send-ask on');
    }
  }, 180000);

  test('permissions.json: a denied command is refused with no question, and one the rules cannot judge is asked even with asking off', async () => {
    const { page } = ctx;
    const { here, there } = await twoPanes();
    const targetScope = `[data-pane-id="${there}"]`;
    const senderScope = `[data-pane-id="${here}"]`;
    const send = (line, marker) =>
      typeCommand(
        page,
        here,
        `${TMUXY_CLI} pane send -t ${there} '${line}' Enter; echo "${marker}=$?"`,
      );
    const allowWithShortcut = async () => {
      const accelerator = process.platform === 'darwin' ? 'Meta' : 'Control';
      await page.keyboard.down(accelerator);
      await page.keyboard.press('Enter');
      await page.keyboard.up(accelerator);
    };

    try {
      // With asking off, anything would be typed unasked: what follows is
      // then the file's doing and nothing else's.
      ctx.session.runAsOperator('set -g @tmuxy-send-ask off');
      fs.mkdirSync(path.dirname(PERMISSIONS_FILE), { recursive: true });
      fs.writeFileSync(
        PERMISSIONS_FILE,
        JSON.stringify({
          callers: { '*': { allow: ['Send(echo *)'], deny: ['Send(rm *)'] } },
        }),
      );

      // 1. Denied: the sender is told which rule, exits 1, and the target
      //    never shows a question or the command.
      await send('rm -rf /tmp/tmuxy-e2e-not-there', 'denied');
      await waitForTerminalText(page, 'denied by `Send(rm *)`', 20000, { scope: senderScope });
      await waitForTerminalText(page, 'denied=1', 15000, {
        scope: senderScope,
        notOnLineWith: 'echo',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
      expect(await screenOf(page, there)).not.toContain('tmuxy-e2e-not-there');

      //    The file is the app's, wherever the sender says its config is:
      //    the same send from a shell that names an empty directory is
      //    refused by the same rule.
      await typeCommand(
        page,
        here,
        `XDG_CONFIG_HOME=/tmp/tmuxy-e2e-no-config ${TMUXY_CLI} pane send -t ${there} 'rm -rf /tmp/tmuxy-e2e-elsewhere' Enter; echo "moved=$?"`,
      );
      await waitForTerminalText(page, 'moved=1', 20000, {
        scope: senderScope,
        notOnLineWith: 'echo',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
      expect(await screenOf(page, there)).not.toContain('tmuxy-e2e-elsewhere');

      // 2. Two commands on one line: the rules match text, so this is asked,
      //    though `Send(echo *)` matches it and asking is off. Allowed by the
      //    user, both run.
      await send('echo perm-one; echo perm-two', 'compound');
      const overlay = await waitForAskOverlay(page, there, here);
      expect(overlay.questions.join(' ')).toContain('echo perm-one; echo perm-two');
      expect(await screenOf(page, there)).not.toContain('perm-two');
      await allowWithShortcut();
      await waitForNoAskOverlay(page, there);
      await waitForTerminalText(page, 'perm-two', 20000, {
        scope: targetScope,
        notOnLineWith: 'echo perm',
      });

      // 3. A command an allow rule matches is asked too: the file skips no
      //    question. Declined, nothing lands.
      await send('echo perm-allowed', 'allowed');
      await waitForAskOverlay(page, there, here);
      await page.click(`[data-pane-ask="${there}"] [data-ask-choice="no"]`);
      await waitForNoAskOverlay(page, there);
      await waitForTerminalText(page, 'allowed=1', 15000, {
        scope: senderScope,
        notOnLineWith: 'echo',
      });
      expect(await screenOf(page, there)).not.toContain('perm-allowed');

      // 4. A file that is not rules refuses everything, and says what is wrong.
      fs.writeFileSync(PERMISSIONS_FILE, '{ "callers": { "*": { "deny": ["rm *"] } } }');
      await send('echo perm-broken', 'broken');
      await waitForTerminalText(page, 'cannot be read as rules', 20000, { scope: senderScope });
      await waitForTerminalText(page, 'broken=1', 15000, {
        scope: senderScope,
        notOnLineWith: 'echo',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
      expect(await screenOf(page, there)).not.toContain('perm-broken');

      // 5. With the file gone the option decides again: typed, unasked.
      fs.rmSync(PERMISSIONS_FILE);
      await send('echo perm-no-file', 'nofile');
      await waitForTerminalText(page, 'perm-no-file', 20000, {
        scope: targetScope,
        notOnLineWith: 'echo perm',
      });
      expect(await page.$(`[data-pane-ask="${there}"]`)).toBeNull();
    } finally {
      // The file and the option outlive the test on the shared server.
      fs.rmSync(PERMISSIONS_FILE, { force: true });
      ctx.session.runAsOperator('set -g @tmuxy-send-ask on');
    }
  }, 240000);
});
