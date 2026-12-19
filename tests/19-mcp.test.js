/**
 * An MCP client driving the session through `POST /mcp`.
 *
 * The agent's side is HTTP, exactly as an MCP client sends it: JSON-RPC to
 * the server, no browser involved. The user's side is the page: what the
 * agent does has to show up there, and typing into a pane has to wait for the
 * user to allow it in that pane, through the same question `tmuxy pane send`
 * asks.
 */

const {
  describeE2E,
  waitForShellPrompt,
  waitForPaneCount,
  waitForTerminalText,
  waitForCondition,
  waitUntil,
  settled,
} = require('./helpers');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TMUXY_URL } = require('./helpers/config');

/** An MCP client for one session: the handshake, then tool calls. */
async function mcpClient(session) {
  const url = `${TMUXY_URL}/mcp?session=${encodeURIComponent(session)}`;
  let sessionId = null;
  let nextId = 1;
  const rpc = async (method, params) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(sessionId && { 'mcp-session-id': sessionId }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    });
    if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
    sessionId = response.headers.get('mcp-session-id') ?? sessionId;
    const body = await response.json();
    if (body.error) throw new Error(`${method}: ${body.error.message}`);
    return body.result;
  };
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'e2e-agent', version: '1' },
  });
  return {
    /** A tool's answer, or its failure as an error. */
    call: async (name, args = {}) => {
      const result = await rpc('tools/call', { name, arguments: args });
      if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
      return result.structuredContent;
    },
  };
}

/** A pane's box on screen, or null when it is not drawn. */
async function paneBox(page, paneId) {
  return page.evaluate((id) => {
    const r = document
      .querySelector(`[data-pane-id="${id}"] [role="log"]`)
      ?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, paneId);
}

/** A tab's box and label in the strip, or null when it is not drawn. */
async function tabBox(page, tabId) {
  return page.evaluate((id) => {
    const el = document.querySelector(`.tab-list .tab-name[data-window-id="${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const label = el.querySelector('.tab-name-label');
    const lr = label?.getBoundingClientRect();
    return {
      width: r.width,
      height: r.height,
      label: label?.textContent?.trim() ?? '',
      labelVisible: Boolean(lr && lr.width > 0 && lr.height > 0),
      active: el.getAttribute('aria-selected') === 'true',
    };
  }, tabId);
}

/** The question drawn over a pane, once its words can be read: its lines. */
const questionOver = (page, paneId) =>
  waitForCondition(
    page,
    () =>
      page.evaluate((id) => {
        const el = document.querySelector(`[data-pane-ask="${id}"]`);
        const r = el?.querySelector('.ask-overlay-text')?.getBoundingClientRect();
        if (!r || r.width < 40 || r.height < 20) return null;
        return [...el.querySelectorAll('.ask-overlay-question')].map((q) => q.textContent);
      }, paneId),
    20000,
    `the question over ${paneId} to be readable`,
  );

describeE2E('Scenario: an MCP client sees and drives the session', {}, (ctx) => {
  test('a split appears, a send waits for the user to allow it, the output is read back, the pane closes', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const agent = await mcpClient(ctx.session.name);

    // 1. Eyes: the agent sees the one pane and session status the user sees.
    const { panes } = await agent.call('pane_list');
    expect(panes).toHaveLength(1);
    const userPane = panes[0].id;
    expect(panes[0].active).toBe(true);
    expect(panes[0].kind).toBe('tab');
    const initialStatus = await agent.call('status');
    expect(initialStatus).toMatchObject({
      session: ctx.session.name,
      activePane: userPane,
      tabs: 1,
      panes: 1,
      readOnly: false,
    });
    expect(initialStatus.tmuxVersion).toBeTruthy();
    expect(initialStatus.viewers).toBeGreaterThanOrEqual(1);

    // 2. Splits right and down, drawn on the page in those positions, with the
    //    keyboard left where it was.
    const { paneId } = await agent.call('pane_split', { direction: 'right' });
    await waitForPaneCount(page, 2);
    const rightBox = await waitUntil(() => paneBox(page, paneId), {
      what: `${paneId} to be drawn`,
      deadline: 15000,
    });
    const userBox = await waitUntil(() => paneBox(page, userPane), {
      what: `${userPane} to stay drawn`,
    });
    expect(rightBox.left).toBeGreaterThanOrEqual(userBox.right - 2);
    const statusAfterRight = await agent.call('status');
    expect(statusAfterRight.activePane).toBe(userPane);
    expect(statusAfterRight.panes).toBe(2);

    const { paneId: downId } = await agent.call('pane_split', {
      pane: paneId,
      direction: 'down',
      command: 'echo mcp-down-ok; exec sleep 600',
    });
    await waitForPaneCount(page, 3);
    const downBox = await waitUntil(() => paneBox(page, downId), {
      what: `${downId} to be drawn`,
      deadline: 15000,
    });
    const upperBox = await waitUntil(() => paneBox(page, paneId), {
      what: `${paneId} above ${downId}`,
    });
    expect(downBox.top).toBeGreaterThanOrEqual(upperBox.bottom - 2);
    await waitForTerminalText(page, 'mcp-down-ok', 20000, {
      scope: `[data-pane-id="${downId}"]`,
    });
    const statusAfterDown = await agent.call('status');
    expect(statusAfterDown.activePane).toBe(userPane);
    const killedDown = await agent.call('pane_kill', { pane: downId });
    expect(killedDown).toEqual({ paneId: downId, killed: true });
    await waitForPaneCount(page, 2);

    // 3. Hands, with the user's permission. The send blocks on the question,
    //    which is drawn over the target pane naming the agent and the keys.
    const sending = agent.call('pane_send_keys', {
      pane: paneId,
      keys: ["echo 'mcp-e2e-#{ok}'", 'Enter'],
      timeout_seconds: 60,
    });
    const question = await questionOver(page, paneId);
    expect(question[0]).toBe("e2e-agent wants to send echo 'mcp-e2e-#{ok}'.Allow?");
    // Nothing is typed before the user answers: that is the point of asking.
    const before = await page.evaluate(
      (id) => document.querySelector(`[data-pane-id="${id}"] [role="log"]`)?.textContent ?? '',
      paneId,
    );
    expect(before).not.toContain('mcp-e2e-');
    await page.click(`[data-pane-ask="${paneId}"] [data-ask-choice="yes"]`);
    expect(await sending).toEqual({ paneId, sent: true, asked: true });

    // 4. The output lands — on the page, and in what the agent reads back.
    await waitForTerminalText(page, 'mcp-e2e-#{ok}', 20000, {
      scope: `[data-pane-id="${paneId}"]`,
      notOnLineWith: 'echo',
    });
    const seen = await agent.call('pane_wait_for', {
      pane: paneId,
      pattern: '^mcp-e2e-#\\{ok\\}$',
      timeout_seconds: 10,
    });
    expect(seen.line).toBe('mcp-e2e-#{ok}');
    const captured = await agent.call('pane_capture', { pane: paneId });
    expect(captured.paneId).toBe(paneId);
    expect(captured.text).toContain('mcp-e2e-#{ok}');
    expect(captured.width).toBeGreaterThan(0);
    expect(captured.height).toBeGreaterThan(0);
    expect(captured.cursor.x).toBeGreaterThanOrEqual(0);
    expect(captured.cursor.y).toBeGreaterThanOrEqual(0);

    // 5. Into a program the user allowed (`@tmuxy-send-allow-into`, meant for
    //    an agent's prompt): no question, the keys land at once. The pane runs
    //    a shell here, so its shell is the program allowed.
    const { panes: now } = await agent.call('pane_list');
    const program = now.find((p) => p.id === paneId).command;
    try {
      ctx.session.runAsOperator(`set -g @tmuxy-send-allow-into ${program}`);
      const unasked = await agent.call('pane_send_keys', {
        pane: paneId,
        keys: ["echo 'mcp-e2e-unasked'", 'Enter'],
      });
      expect(unasked).toEqual({ paneId, sent: true, asked: false });
      await waitForTerminalText(page, 'mcp-e2e-unasked', 20000, {
        scope: `[data-pane-id="${paneId}"]`,
        notOnLineWith: 'echo',
      });
      const askShown = await settled(
        () =>
          page.evaluate((id) => document.querySelector(`[data-pane-ask="${id}"]`) !== null, paneId),
        { what: `no ask overlay over ${paneId}` },
      );
      expect(askShown).toBe(false);
    } finally {
      // Global options outlive the test on the shared server.
      ctx.session.runAsOperator('set -gu @tmuxy-send-allow-into');
    }

    // 6. Closed, and gone from the page.
    const killed = await agent.call('pane_kill', { pane: paneId });
    expect(killed).toEqual({ paneId, killed: true });
    await waitForPaneCount(page, 1);
    await waitUntil(() => paneBox(page, userPane), { what: `${userPane} to stay drawn` });
  }, 180000);

  test('a float and a preview open over the tab, the keyboard stays with the user, and both close', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const agent = await mcpClient(ctx.session.name);
    const userPane = (await agent.call('status')).activePane;
    const keyboardStaysWith = (pane) =>
      waitUntil(async () => (await agent.call('status')).activePane === pane, {
        what: `the keyboard to stay in ${pane}`,
      });

    // 1. A float running the agent's command, docked to the right edge, drawn
    //    with what it printed.
    const { paneId: floatId } = await agent.call('pane_float', {
      command: 'echo mcp-float-ok; exec sleep 600',
      position: 'right',
    });
    const drawerBox = await waitUntil(() => paneBox(page, floatId), {
      what: `${floatId} to be drawn`,
      deadline: 20000,
    });
    const viewport = page.viewportSize();
    expect(drawerBox.right).toBeGreaterThanOrEqual(viewport.width - 40);
    expect(drawerBox.left).toBeGreaterThan(0);
    await waitForTerminalText(page, 'mcp-float-ok', 20000, {
      scope: `[data-pane-id="${floatId}"]`,
    });
    await keyboardStaysWith(userPane);

    // A send into the float is asked on the float, a drawer here, and typed
    // once the user allows it.
    const sending = agent.call('pane_send_keys', {
      pane: floatId,
      keys: ['mcp-drawer-typed'],
      timeout_seconds: 60,
    });
    const asked = await questionOver(page, floatId);
    expect(asked[0]).toContain('e2e-agent wants to send mcp-drawer-typed');
    await page.click(`[data-pane-ask="${floatId}"] [data-ask-choice="yes"]`);
    expect(await sending).toEqual({ paneId: floatId, sent: true, asked: true });
    await waitForTerminalText(page, 'mcp-drawer-typed', 20000, {
      scope: `[data-pane-id="${floatId}"]`,
    });

    await agent.call('pane_kill', { pane: floatId, force: true });
    await waitForCondition(
      page,
      async () => (await paneBox(page, floatId)) === null,
      15000,
      `${floatId} to close`,
    );

    // 2. A preview of a markdown file, rendered in a float of its own.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-mcp-preview-'));
    try {
      const file = path.join(dir, 'notes.md');
      fs.writeFileSync(file, '# MCP preview heading\n\nSome text.\n');
      const { paneId: previewId } = await agent.call('open_preview', { path: file });
      await waitForCondition(
        page,
        () =>
          page.evaluate(() => {
            const h = [...document.querySelectorAll('.preview-markdown h1')].find(
              (el) => el.textContent === 'MCP preview heading',
            );
            const r = h?.getBoundingClientRect();
            return r && r.width > 0 && r.height > 0;
          }),
        20000,
        'the preview heading to be drawn',
      );
      await keyboardStaysWith(userPane);
      await agent.call('pane_kill', { pane: previewId, force: true });
      await waitForCondition(
        page,
        () => page.evaluate(() => document.querySelector('.preview-markdown') === null),
        15000,
        'the preview to close',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    await waitUntil(() => paneBox(page, userPane), { what: `${userPane} to stay drawn` });
  }, 120000);

  test('a tab opens in the strip without taking the keyboard, its panes and screen are read back, and closing its pane removes it', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const agent = await mcpClient(ctx.session.name);

    // 1. One tab to start, active in both tab_list and the tab strip.
    const startStatus = await agent.call('status');
    const origTab = startStatus.activeTab;
    const origPane = startStatus.activePane;
    const { tabs: beforeTabs } = await agent.call('tab_list');
    expect(beforeTabs).toHaveLength(1);
    expect(beforeTabs[0]).toMatchObject({ id: origTab, active: true, panes: 1 });
    const origTabShown = await waitUntil(() => tabBox(page, origTab), {
      what: `${origTab} in the tab strip`,
    });
    expect(origTabShown.active).toBe(true);

    // 2. Open a named background tab running a command that fills scrollback.
    const { tabId } = await agent.call('tab_create', {
      name: 'mcp-bg',
      command:
        'i=1; while [ $i -le 80 ]; do echo mcp-tab-line-$i; i=$((i+1)); done; echo mcp-tab-ready; exec sleep 600',
    });
    expect(tabId).toMatch(/^@\d+$/);
    const bgTabShown = await waitUntil(
      async () => {
        const box = await tabBox(page, tabId);
        return box && box.label === 'mcp-bg' && box.labelVisible ? box : null;
      },
      { what: `tab ${tabId} ("mcp-bg") drawn in the strip`, deadline: 15000 },
    );
    expect(bgTabShown.active).toBe(false);

    // Focus stays on the original tab and pane.
    const afterCreate = await agent.call('status');
    expect(afterCreate).toMatchObject({
      activeTab: origTab,
      activePane: origPane,
      tabs: 2,
      panes: 2,
    });
    const { tabs: twoTabs } = await agent.call('tab_list');
    expect(twoTabs).toHaveLength(2);
    expect(twoTabs.find((t) => t.id === origTab)).toMatchObject({ active: true, panes: 1 });
    expect(twoTabs.find((t) => t.id === tabId)).toMatchObject({
      name: 'mcp-bg',
      active: false,
      panes: 1,
    });
    await waitUntil(() => paneBox(page, origPane), { what: `${origPane} to stay drawn` });

    // 3. List only the new tab's panes, wait for its output, and capture both
    //    its visible screen and its scrollback while it is in the background.
    const { panes: bgPanes } = await agent.call('pane_list', { tab: tabId });
    expect(bgPanes).toHaveLength(1);
    const bgPane = bgPanes[0];
    expect(bgPane).toMatchObject({ tab: tabId, active: false, kind: 'tab' });

    const matched = await agent.call('pane_wait_for', {
      pane: bgPane.id,
      pattern: '^mcp-tab-ready$',
      timeout_seconds: 15,
    });
    expect(matched).toMatchObject({ paneId: bgPane.id, line: 'mcp-tab-ready' });

    const screen = await agent.call('pane_capture', { pane: bgPane.id });
    expect(screen.paneId).toBe(bgPane.id);
    expect(screen.text).toContain('mcp-tab-ready');
    expect(screen.width).toBeGreaterThan(0);
    expect(screen.height).toBeGreaterThan(0);
    expect(screen.cursor.x).toBeGreaterThanOrEqual(0);
    expect(screen.cursor.y).toBeGreaterThanOrEqual(0);

    const withHistory = await agent.call('pane_capture', { pane: bgPane.id, scrollback: 200 });
    expect(withHistory.text).toContain('mcp-tab-line-1');
    expect(withHistory.text).toContain('mcp-tab-ready');

    // 4. Clicking the new tab in the strip renders its pane and output;
    //    clicking back returns to the original pane.
    await page.click(`.tab-list .tab-name[data-window-id="${tabId}"] .tab-name-label`);
    await waitUntil(() => paneBox(page, bgPane.id), {
      what: `${bgPane.id} drawn after switching to ${tabId}`,
      deadline: 15000,
    });
    await waitForTerminalText(page, 'mcp-tab-ready', 15000, {
      scope: `[data-pane-id="${bgPane.id}"]`,
    });
    await page.click(`.tab-list .tab-name[data-window-id="${origTab}"] .tab-name-label`);
    await waitUntil(() => paneBox(page, origPane), {
      what: `${origPane} drawn after switching back`,
      deadline: 15000,
    });

    // 5. Closing its pane removes the tab from the strip and tab_list.
    const killed = await agent.call('pane_kill', { pane: bgPane.id });
    expect(killed).toEqual({ paneId: bgPane.id, killed: true });
    await waitUntil(async () => (await tabBox(page, tabId)) === null, {
      what: `tab ${tabId} to leave the strip`,
      deadline: 15000,
    });
    const { tabs: afterKill } = await agent.call('tab_list');
    expect(afterKill).toHaveLength(1);
    expect(afterKill[0].id).toBe(origTab);
    await waitUntil(() => paneBox(page, origPane), { what: `${origPane} to stay drawn` });
  }, 120000);
});
