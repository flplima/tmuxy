/**
 * An agent's approval dialog is read off its screen: Antigravity has no hook
 * for one, and Claude Code and Codex fire none when it is answered — so the
 * server reads the bottom of every agent pane its hooks have marked
 * (tmuxy-core/src/host/socket_watch/agent_screen.rs).
 *
 * The agent is a shell under the name `claude`, which is all the server goes
 * by: it plays the agent's hook (the pane marked working), draws a dialog,
 * and waits for the answer the way an agent does, on the keyboard. It uses
 * builtins only, so it stays the pane's foreground command throughout, as an
 * agent does while its tools run.
 *
 * A turn cancelled with Esc fires no Claude Code hook either: the same read
 * takes a working pane to idle once its screen holds still, while a running
 * turn's spinner timer keeps it moving.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  typeInTerminal,
  pressEnter,
  waitForShellPrompt,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  waitForPaneCount,
  waitForCondition,
  killPaneKeyboard,
  paneHeaderMark: headerMark,
} = require('./helpers');
const { tmuxyCli, tmuxyCliAsync, tmuxRunAsOperator } = require('./helpers/cli');
const { expectDialogCentredInMonospace } = require('./helpers/dialog');
const { settled } = require('./helpers/wait');

/** The text a pane shows. */
function screenText(page, paneId) {
  return page.evaluate(
    (id) => document.querySelector(`[data-pane-id="${id}"] [role="log"]`)?.textContent ?? '',
    paneId,
  );
}

/** What a wait reports when it times out: the mark, and the pane's screen. */
async function seen(page, paneId, waitingFor) {
  const mark = await headerMark(page, paneId);
  const screen = await screenText(page, paneId);
  return `${waitingFor}; the header shows ${mark}, the pane ${JSON.stringify(screen.trim().slice(-300))}`;
}

/** A shell that runs as `claude`: what `pane_current_command` reads. */
function fakeAgent() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-e2e-agent-'));
  const agent = path.join(dir, 'claude');
  fs.copyFileSync('/bin/bash', agent);
  fs.chmodSync(agent, 0o755);
  return { agent, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

describeE2E(
  'Scenario: an agent pane needs the user while its dialog is up, works on once it is answered, and goes idle when the turn is cancelled',
  {},
  (ctx) => {
    test('a dialog on screen marks the pane needs-input → the answer marks it working → a running turn stays working → a cancelled one goes idle', async () => {
      const { page } = ctx;
      await ctx.setupPage();
      await waitForShellPrompt(page);
      // Two panes, so each has a header that shows its state.
      await splitPaneKeyboard(page, 'horizontal');
      await waitForPaneCount(page, 2);
      await waitForShellPrompt(page);
      const paneId = await page.evaluate(() => window.app?.view().activePaneId);
      const { agent, remove } = fakeAgent();
      try {
        // The turn's first hook: the agent is working.
        tmuxyCli(['pane', 'state', 'working', paneId]);
        await waitForCondition(
          page,
          async () => (await headerMark(page, paneId)) === 'working',
          10000,
          () => seen(page, paneId, 'the pane to show it is working'),
        );

        // After the dialog, the turn's spinner and its timer tick every
        // second until a key cancels the turn; then the screen holds still.
        const dialog = 'Do you want to proceed?\\n> 1. Yes\\n  2. No\\n';
        const spinner =
          'i=0; until read -t 1; do i=$((i+1)); printf "\\033[2J\\033[H* Percolating... (%ds)\\n" $i; done';
        await typeInTerminal(
          page,
          `${agent} -c 'printf "\\033[2J\\033[H"; printf "${dialog}"; read; ${spinner}; printf "\\033[2J\\033[HInterrupted\\n"; read -t 120'`,
          { target: `[data-pane-id="${paneId}"] [role="log"]` },
        );
        await pressEnter(page);
        await waitForCondition(
          page,
          async () => (await headerMark(page, paneId)) === 'needs-input',
          // The screen is read every 1.5 s and tmux reports the option within
          // about a second: a mark that waits for the 15 s idle heartbeat is late.
          5000,
          () => seen(page, paneId, 'the dialog to mark the pane needs-input'),
        );

        // Answered on the keyboard, as the user does: the tool runs, and no
        // hook says so until it finishes.
        await pressEnter(page);
        await waitForCondition(
          page,
          async () => (await headerMark(page, paneId)) === 'working',
          // The screen is read every 1.5 s and tmux reports the option within
          // about a second: a mark that waits for the 15 s idle heartbeat is late.
          5000,
          () => seen(page, paneId, 'the answered dialog to mark the pane working again'),
        );

        // A turn that runs without a hook for longer than the screen takes
        // to settle (three still reads, 1.5 s apart) stays working: waited
        // for on the spinner's own timer, not a sleep.
        const state = () =>
          ctx.session.runCommand(`show-options -pqv -t ${paneId} @tmuxy-pane-state`).trim();
        const ticked = async () => {
          const text = await screenText(page, paneId);
          return Number(/Percolating\.\.\. \((\d+)s\)/.exec(text)?.[1] ?? 0);
        };
        await waitForCondition(
          page,
          async () => (await ticked()) >= 8,
          30000,
          () => seen(page, paneId, 'the running turn to tick for 8 seconds'),
        );
        expect(state()).toBe('working');
        expect(
          await settled(() => headerMark(page, paneId), { what: "the running turn's mark" }),
        ).toBe('working');

        // Cancelled (Esc in the real agent), the screen holds still: idle.
        await pressEnter(page);
        await waitForCondition(
          page,
          async () => state() === 'idle' && (await headerMark(page, paneId)) !== 'working',
          20000,
          () => seen(page, paneId, 'the cancelled turn to mark the pane idle'),
        );
      } finally {
        tmuxRunAsOperator(`send-keys -t ${paneId} C-c`);
        tmuxyCli(['pane', 'state', 'clear', paneId]);
        remove();
      }
    }, 120000);
  },
);

/** The close confirmation as drawn: null unless it has a box on screen. */
async function closeQuestion(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="close-confirm"]');
    const box = dialog?.getBoundingClientRect();
    if (!dialog || !box || box.width < 100 || box.height < 40) return null;
    const inView = box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight;
    return inView ? dialog.textContent : null;
  });
}

const paneIds = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.pane-layout-item[data-pane-id]')].map(
      (el) => el.dataset.paneId,
    ),
  );

describeE2E('Scenario: closing a pane that says it is working asks first', {}, (ctx) => {
  test('the close keys on a working pane ask → Escape keeps it → the ✕ asks again → Enter closes it → an idle pane closes at once', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 2);
    await waitForShellPrompt(page);
    const busy = await page.evaluate(() => window.app?.view().activePaneId);

    tmuxyCli(['pane', 'state', 'working', busy]);
    await waitForCondition(
      page,
      async () => (await headerMark(page, busy)) === 'working',
      10000,
      () => seen(page, busy, 'the pane to show it is working'),
    );

    // The keyboard's close: held, with the question on screen.
    await killPaneKeyboard(page);
    await waitForCondition(
      page,
      async () => (await closeQuestion(page)) !== null,
      10000,
      'the close keys to ask before closing a working pane',
    );
    expect(await closeQuestion(page)).toMatch(/still working/);
    expect(await paneIds(page)).toContain(busy);
    await expectDialogCentredInMonospace(page);

    // Escape keeps the pane, and it is still the working one.
    await page.keyboard.press('Escape');
    await waitForCondition(
      page,
      async () => (await closeQuestion(page)) === null,
      5000,
      'Escape to dismiss the question',
    );
    expect(await paneIds(page)).toHaveLength(2);
    expect(await headerMark(page, busy)).toBe('working');

    // The header's ✕ is the same close: it asks too, and Enter says yes.
    await page.click(`[data-pane-id="${busy}"] .pane-header-close`);
    await waitForCondition(
      page,
      async () => (await closeQuestion(page)) !== null,
      10000,
      'the ✕ to ask before closing a working pane',
    );
    await page.keyboard.press('Enter');
    await waitForPaneCount(page, 1);
    expect(await paneIds(page)).not.toContain(busy);
    expect(await closeQuestion(page)).toBeNull();

    // A pane that says nothing about itself closes at once, as it always did.
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 2);
    await waitForShellPrompt(page);
    await killPaneKeyboard(page);
    await waitForPaneCount(page, 1);
    expect(await closeQuestion(page)).toBeNull();
  }, 120000);
});

/**
 * An orchestrator waits on its agents' states, not their screens: a
 * collapsed row in a stack is one line tall, and its screen says nothing.
 * `tmuxy agent wait` reads `@tmuxy-pane-state`, which the agents' hooks set;
 * here the test sets it, as a hook would, with `tmuxy pane state`.
 */
describeE2E("Scenario: an orchestrator waits on its agents' states", {}, (ctx) => {
  test('agent wait ends when a labelled pane needs the user, --all waits for every one, and a timeout or an unknown label fails', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const first = await page.evaluate(() => window.app?.view().activePaneId);
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 2);
    const second = await page.evaluate(() => window.app?.view().activePaneId);
    const label = (pane, name) =>
      ctx.session.runAsOperator(`set-option -p -t ${pane} @tmuxy-label ${name}`);
    label(first, 'child-a');
    label(second, 'child-b');
    try {
      // Working when the wait begins. `--now` counts a pane already in a
      // wanted state, so the wait's first read and the writes below may
      // come in either order; that an already-settled pane does not end a
      // plain wait is the unit tests' (agents/wait_tests.rs).
      tmuxyCli(['pane', 'state', 'working', first]);
      tmuxyCli(['pane', 'state', 'working', second]);

      const any = tmuxyCliAsync([
        'agent',
        'wait',
        'child-a',
        'child-b',
        '--now',
        '--until',
        'needs-input',
        '--for',
        '30s',
        '--json',
      ]);
      tmuxyCli(['pane', 'state', 'needs-input', first]);
      const answered = await any;
      expect(answered.code).toBe(0);
      expect(JSON.parse(answered.stdout)).toEqual({
        ok: true,
        panes: [{ paneId: first, label: 'child-a', state: 'needs-input', report: null }],
      });

      const all = tmuxyCliAsync([
        'agent',
        'wait',
        '--all',
        '--now',
        '--until',
        'done,error',
        first,
        second,
        '--for',
        '30s',
      ]);
      tmuxyCli(['pane', 'state', 'error', second]);
      tmuxyCli(['pane', 'state', 'unread', first]);
      const both = await all;
      expect(both.code).toBe(0);
      expect(both.stdout.trim().split('\n').sort()).toEqual(
        [`${first} child-a unread`, `${second} child-b error`].sort(),
      );

      const late = await tmuxyCliAsync([
        'agent',
        'wait',
        'child-b',
        '--until',
        'idle',
        '--for',
        '2s',
      ]);
      expect(late.code).toBe(1);
      expect(late.stderr).toContain('timed out');
      const nobody = await tmuxyCliAsync(['agent', 'wait', 'nobody', '--for', '2s']);
      expect(nobody.code).toBe(3);

      // A pane that goes away is not a pane that finished: exit 3, unless
      // the wait was for exactly that.
      const gone = tmuxyCliAsync(['agent', 'wait', 'child-b', '--for', '30s']);
      const goneAsked = tmuxyCliAsync([
        'agent',
        'wait',
        'child-b',
        '--until',
        'exited',
        '--for',
        '30s',
      ]);
      tmuxyCli(['pane', 'kill', second]);
      const ended = await gone;
      expect(ended.code).toBe(3);
      expect(ended.stderr).toContain(`${second} went away`);
      expect((await goneAsked).code).toBe(0);
    } finally {
      for (const pane of [first, second]) {
        try {
          tmuxyCli(['pane', 'state', 'clear', pane]);
        } catch {
          // The test closed it.
        }
      }
    }
  }, 120000);
});

/**
 * A program can say what it is doing in its own output, with the program
 * status protocol (OSC 7501): nothing is installed and no hook runs. The
 * "program" here is the shell's `printf`, which is all a build script or a
 * deploy tool needs to report.
 */
describeE2E(
  'Scenario: a program reports its status in its output and its pane shows it',
  {},
  (ctx) => {
    test('each reported state marks the pane, a new prompt ends a working one, and a result waits to be seen', async () => {
      const { page } = ctx;
      await ctx.setupPage();
      await waitForShellPrompt(page);
      const first = await page.evaluate(() => window.app?.view().activePaneId);
      // Two panes, so each has a header that shows its state.
      await splitPaneKeyboard(page, 'horizontal');
      await waitForPaneCount(page, 2);
      await waitForShellPrompt(page);
      const paneId = await page.evaluate(() => window.app?.view().activePaneId);
      expect(paneId).not.toBe(first);

      /** Print one OSC sequence from the pane in front, to its own terminal or `to` another. */
      const print = async (body, to = '') => {
        await typeInTerminal(page, `printf '\\033]${body}\\033\\\\'${to}`, {
          target: `[data-pane-id="${paneId}"] [role="log"]`,
        });
        await pressEnter(page);
      };
      const shows = (pane, mark, waitingFor) =>
        waitForCondition(
          page,
          async () => (await headerMark(page, pane)) === mark,
          10000,
          () => seen(page, pane, waitingFor),
        );

      try {
        await print('7501;state=working:app=make');
        await shows(paneId, 'working', 'the pane to show its program is working');

        // "Apply 3 to add?", as the protocol carries free text: base64.
        await print('7501;state=blocked:kind=permission:msg=QXBwbHkgMyB0byBhZGQ/');
        await shows(paneId, 'needs-input', 'a blocked program to mark the pane needs-input');
        // Pointing at the mark says what the program is waiting for.
        await page.hover(
          `[data-pane-tab="${paneId}"] .pane-state-mark, [data-pane-id="${paneId}"] .pane-header-icon-menu .pane-state-mark`,
        );
        await waitForCondition(
          page,
          () =>
            page.evaluate(() => {
              const tip = document.querySelector('[data-testid="tooltip"]');
              const box = tip?.getBoundingClientRect();
              return (
                !!box && box.width > 0 && tip.textContent === 'Needs your approval: Apply 3 to add?'
              );
            }),
          10000,
          async () =>
            `the mark's tooltip to say what the program asked; it says ${JSON.stringify(
              await page.evaluate(
                () => document.querySelector('[data-testid="tooltip"]')?.textContent ?? null,
              ),
            )}`,
        );

        // tmux holds the text beside the state, for whatever reads the pane
        // without having seen its output: another host, another session's.
        const heldText = () =>
          ctx.session.runCommand(`display-message -p -t ${paneId} '#{@tmuxy-pane-status}'`).trim();
        expect(heldText()).toBe('state=blocked:kind=permission:msg=QXBwbHkgMyB0byBhZGQ/');

        await print('7501;state=error');
        await shows(paneId, 'error', 'a failed program to mark the pane');

        await print('7501;state=clear');
        await shows(paneId, null, 'a cleared status to take the mark off');
        expect(heldText()).toBe('');

        // The shell's prompt mark ends a command that was still working.
        await print('7501;state=working');
        await shows(paneId, 'working', 'the pane to show its program is working again');
        await print('133;A');
        await shows(paneId, null, 'a new prompt to end the working state');

        // A result is for the pane the user is not looking at: reported on
        // the other pane's terminal, it waits there until that pane is in front.
        const tty = ctx.session.runCommand(`display-message -p -t ${first} '#{pane_tty}'`).trim();
        expect(tty).toMatch(/^\/dev\//);
        await print('7501;state=done', ` > ${tty}`);
        await shows(first, 'unread', 'a finished program to leave its result on the other pane');

        await navigatePaneKeyboard(page, 'next');
        await waitForCondition(
          page,
          async () => (await page.evaluate(() => window.app?.view().activePaneId)) === first,
          10000,
          'the first pane to come in front',
        );
        await shows(first, null, 'the result to be taken as seen once its pane is in front');
      } finally {
        tmuxyCli(['pane', 'state', 'clear', paneId]);
        tmuxyCli(['pane', 'state', 'clear', first]);
      }
    }, 120000);
  },
);
