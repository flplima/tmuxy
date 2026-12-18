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
    return r && r.width > 0 && r.height > 0 ? { width: r.width, height: r.height } : null;
  }, paneId);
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

    // 1. Eyes: the agent sees the one pane the user sees.
    const { panes } = await agent.call('pane_list');
    expect(panes).toHaveLength(1);
    const userPane = panes[0].id;
    expect(panes[0].active).toBe(true);

    // 2. A split, drawn on the page, with the keyboard left where it was.
    const { paneId } = await agent.call('pane_split', { direction: 'right' });
    await waitForPaneCount(page, 2);
    await waitForCondition(page, () => paneBox(page, paneId), 15000, `${paneId} to be drawn`);
    expect((await agent.call('status')).activePane).toBe(userPane);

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
      expect(await page.$(`[data-pane-ask="${paneId}"]`)).toBeNull();
    } finally {
      // Global options outlive the test on the shared server.
      ctx.session.runAsOperator('set -gu @tmuxy-send-allow-into');
    }

    // 6. Closed, and gone from the page.
    await agent.call('pane_kill', { pane: paneId });
    await waitForPaneCount(page, 1);
    expect(await paneBox(page, userPane)).not.toBeNull();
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
    await waitForCondition(page, () => paneBox(page, floatId), 20000, `${floatId} to be drawn`);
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
});
