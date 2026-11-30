/**
 * The close question when a plugin guards the close (`[[guards]]`). The
 * recording's tmux has no plugins, so the inventory is handed to the machine
 * as its read would (`PLUGINS_RECEIVED`), and the guards' answer is the
 * adapter's (`closeGuards`). The round trip through a real plugin is
 * `tests/18-plugin-guards.test.js`.
 */

import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureProvider } from '../stories/FixtureHarness';
import { asFixture, adapterHolder } from '../stories/fixtures/FixtureAdapter';
import panes from '../stories/fixtures/gen/panes.json';
import { useAppSend } from '../machines/appHooks';
import type { PluginInfo } from '../domain/plugins';

const PANES = asFixture(panes);
const held = adapterHolder();

const GUARDED: PluginInfo[] = [
  { name: 'git', actions: [], linkHosts: [], textLinks: false, guards: ['pane.close'] },
];

const OBJECTION = { plugin: 'git', guard: 'dirty', message: 'vim has 2 unsaved files' };

function Plugins() {
  const send = useAppSend();
  useEffect(() => {
    send({ type: 'PLUGINS_RECEIVED', plugins: GUARDED });
  }, [send]);
  return null;
}

const meta: Meta = {
  title: 'Mocked App/CloseConfirm',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

/** An element of the dialog, once it is on screen with a box of its own. */
async function onScreen(selector: string): Promise<HTMLElement> {
  return waitFor(
    () => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) throw new Error(`no ${selector} yet`);
      const box = el.getBoundingClientRect();
      if (box.width < 20 || box.height < 8) throw new Error(`${selector} is not visible`);
      return el;
    },
    { timeout: 8000, interval: 50 },
  );
}

export const GuardObjectionInTheCloseQuestion: Story = {
  parameters: {
    docs: {
      description: {
        story:
          "A pane a plugin guards: its ✕ holds the close while the plugin is asked, the dialog saying so with Close not yet offered, and then shows the plugin's objection with its [plugin:guard]. Escape keeps the pane; ✕ and Enter close it.",
      },
    },
  },
  render: () => (
    <FixtureProvider
      height={520}
      fixture={PANES}
      start="side-by-side"
      onAdapterReady={held.keep}
      transitions={[{ match: /^kill-pane -t %1$/, to: 'one' }]}
    >
      <Plugins />
      <TmuxyApp />
    </FixtureProvider>
  ),
  play: async () => {
    let release: () => void = () => {};
    held.adapter!.closeGuards = {
      objections: [OBJECTION],
      gate: new Promise((done) => {
        release = done;
      }),
    };
    const closeButton = () => onScreen('[data-pane-id="%1"] button.pane-header-close');
    await userEvent.click(await closeButton());

    // Asked, not answered: the dialog says so, and only Cancel answers.
    await onScreen('[data-close-confirm-checking]');
    const close = (await onScreen('[data-close-confirm="close"]')) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    release();

    const objection = await onScreen('[data-close-confirm-objection="git:dirty"]');
    expect(objection.textContent).toBe('vim has 2 unsaved files [git:dirty]');
    expect(document.querySelector('[data-close-confirm-checking]')).toBeNull();
    expect(close.disabled).toBe(false);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.querySelector('[data-testid="close-confirm"]')).toBeNull());
    expect(held.adapter!.commands.filter((c) => c.startsWith('kill-pane'))).toEqual([]);

    await userEvent.click(await closeButton());
    await onScreen('[data-close-confirm-objection="git:dirty"]');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(held.adapter!.commands).toContain('kill-pane -t %1'));
    await waitFor(() => expect(document.querySelector('[data-pane-id="%1"]')).toBeNull());
  },
};
