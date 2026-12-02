/**
 * The Customize panel over the whole app, and the built-in presets
 * (`tmuxy preset apply core:<id>`) drawn by the real chrome: together the
 * visual regression of the config-driven chrome. A preset's layout is the
 * one `tmuxy-core` resolves for it (`fixtures/presets/*.gen.json`, held
 * equal by `tests/generated/ui_layout.rs`). The round trip through a real
 * host is `tests/16-personalization-customize.test.js`.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { TmuxyApp } from '../../lib';
import { FixtureProvider } from '../../stories/FixtureHarness';
import { asFixture, adapterHolder } from '../../stories/fixtures/FixtureAdapter';
import panes from '../../stories/fixtures/gen/panes.json';
import minimal from '../../stories/fixtures/presets/minimal.gen.json';
import tmuxClassic from '../../stories/fixtures/presets/tmux-classic.gen.json';
import cockpit from '../../stories/fixtures/presets/cockpit.gen.json';
import { storyApp } from '../../stories/storyApp';
import { DEFAULT_UI_LAYOUT } from '../../domain/ui/defaultLayout';
import type { UiLayout } from '../../domain/ui/layout';

const PANES = asFixture(panes);
const held = adapterHolder();

const meta: Meta = {
  title: 'Components/Customize',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

const App = () => (
  <FixtureProvider
    height={520}
    fixture={{ ...PANES, hostname: 'gaphs04' }}
    start="one"
    onAdapterReady={held.keep}
  >
    <TmuxyApp />
  </FixtureProvider>
);

/** What `el` draws: its box, or its children's (a built-in's wrapper draws no box of its own). */
function rectOf(el: Element): DOMRect {
  const boxes = [el, ...el.children]
    .map((node) => node.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  if (boxes.length === 0) return el.getBoundingClientRect();
  const left = Math.min(...boxes.map((r) => r.left));
  const top = Math.min(...boxes.map((r) => r.top));
  const right = Math.max(...boxes.map((r) => r.right));
  const bottom = Math.max(...boxes.map((r) => r.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}
const shown = (el: Element | null) => el !== null && rectOf(el).width > 0 && rectOf(el).height > 0;

/** The item `id` as the chrome draws it in `area`, when it is drawn there. */
const drawn = (root: HTMLElement, id: string, area: string) =>
  root.querySelector(`[data-item="${id}"][data-area="${area}"]`);

/** Wait for the app, then hand it `layout` as the host would push it. */
async function withLayout(root: HTMLElement, layout: UiLayout) {
  await waitFor(() => expect(within(root).getByTestId('tmux-status-bar')).toBeInTheDocument(), {
    timeout: 5000,
  });
  storyApp().send({ type: 'UI_LAYOUT_RECEIVED', layout });
}

/**
 * Customize lists each area's items; Hide, Up and Move send the edit
 * `tmuxy ui hide`/`move` make, and an item `ui.toml` pins has no buttons.
 */
export const Panel: Story = {
  render: () => <App />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, { ...DEFAULT_UI_LAYOUT, pinned: ['core.status.session'] });
    storyApp().send({ type: 'TOGGLE_CUSTOMIZE' });
    const panel = await waitFor(() => within(canvasElement).getByTestId('customize-panel'));
    const right = panel.querySelector<HTMLElement>('[data-customize-area="status.right"]')!;
    expect(shown(right)).toBe(true);
    const host = right.querySelector<HTMLElement>('[data-customize-item="core.status.host"]')!;
    expect(shown(host)).toBe(true);
    const session = within(
      right.querySelector<HTMLElement>('[data-customize-item="core.status.session"]')!,
    );
    expect(session.getByText('set in ui.toml')).toBeVisible();
    expect(session.queryByRole('button', { name: /Hide/ })).toBeNull();

    await userEvent.click(within(host).getByRole('button', { name: 'Hide Host' }));
    await userEvent.click(within(host).getByRole('button', { name: 'Move Host up' }));
    await userEvent.selectOptions(within(host).getByRole('combobox'), 'status.left');
    await waitFor(() =>
      expect(held.adapter!.layoutEdits).toEqual([
        { op: 'hide', id: 'core.status.host', area: 'status.right' },
        { op: 'move', id: 'core.status.host', area: 'status.right', before: 'core.status.inbox' },
        { op: 'move', id: 'core.status.host', area: 'status.left' },
      ]),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(within(canvasElement).queryByTestId('customize-panel')).toBeNull());
  },
};

/** No status line at all, and a top bar with only the app menu. */
export const PresetMinimal: Story = {
  render: () => <App />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, minimal as unknown as UiLayout);
    await waitFor(() => expect(within(canvasElement).queryByTestId('tmux-status-bar')).toBeNull());
    expect(shown(drawn(canvasElement, 'core.topbar.menu', 'topbar.left'))).toBe(true);
    for (const gone of [
      'core.topbar.new-tab',
      'core.topbar.overview',
      'core.topbar.left-sidebar',
    ]) {
      expect(canvasElement.querySelector(`[data-item="${gone}"]`), gone).toBeNull();
    }
  },
};

/** The session left, the window list in the middle, the host then a clock at the right end. */
export const PresetTmuxClassic: Story = {
  render: () => <App />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, tmuxClassic as unknown as UiLayout);
    const bar = await waitFor(() => within(canvasElement).getByTestId('tmux-status-bar'));
    const session = await waitFor(() => {
      const el = drawn(canvasElement, 'core.status.session', 'status.left');
      expect(shown(el)).toBe(true);
      return el!;
    });
    const host = drawn(canvasElement, 'core.status.host', 'status.right')!;
    expect(shown(host)).toBe(true);
    expect(rectOf(session).right).toBeLessThanOrEqual(rectOf(host).left);
    expect(rectOf(host).right).toBeLessThanOrEqual(rectOf(bar).right);
    expect(canvasElement.querySelector('[data-item="core.status.hints"]')).toBeNull();
    expect(canvasElement.querySelector('[data-item="core.topbar.overview"]')).toBeNull();
  },
};

/** The pane's state and command lead the status line, the session ends it; hints and host are gone. */
export const PresetCockpit: Story = {
  render: () => <App />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, cockpit as unknown as UiLayout);
    storyApp().send({
      type: 'TEXT_ITEMS_LOADED',
      values: { 'core.status.pane-state': 'working', 'core.status.command': 'claude' },
    });
    const bar = await waitFor(() => within(canvasElement).getByTestId('tmux-status-bar'));
    const item = (id: string, area: string) =>
      waitFor(() => {
        const el = drawn(canvasElement, id, area);
        expect(shown(el)).toBe(true);
        return el!;
      });
    const state = await item('core.status.pane-state', 'status.left');
    const command = await item('core.status.command', 'status.left');
    const session = await item('core.status.session', 'status.right');
    expect(state).toHaveTextContent('working');
    expect(command).toHaveTextContent('claude');
    expect(rectOf(state).right).toBeLessThanOrEqual(rectOf(command).left);
    expect(rectOf(command).right).toBeLessThanOrEqual(rectOf(session).left);
    expect(rectOf(session).right).toBeLessThanOrEqual(rectOf(bar).right);
    expect(canvasElement.querySelector('[data-item="core.status.hints"]')).toBeNull();
    expect(canvasElement.querySelector('[data-item="core.status.host"]')).toBeNull();
  },
};
