/**
 * The phone's two areas from the layout (docs/CUSTOMIZATION.md): the bottom
 * sheet's views are `phone.bottom`, the key row is `phone.keys`. Here the
 * layout hides the menu, puts the side pane first and adds a `list` panel,
 * and the key row is enter, esc and a key of the user's own that splits the
 * pane. The round trip through a real host and `ui.toml` is
 * `tests/16-personalization-phone.test.js`.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureProvider } from './FixtureHarness';
import { asFixture, adapterHolder } from './fixtures/FixtureAdapter';
import phoneTwoTabs from './fixtures/gen/phone-two-tabs.json';
import { box, ctx } from './phoneStoryHelpers';
import { storyApp } from './storyApp';
import { DEFAULT_UI_LAYOUT } from '../domain/ui/defaultLayout';
import type { UiLayout } from '../domain/ui/layout';

const held = adapterHolder();

const meta: Meta = {
  title: 'Mocked App/Phone Areas',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

const LAYOUT: UiLayout = {
  ...DEFAULT_UI_LAYOUT,
  areas: {
    ...DEFAULT_UI_LAYOUT.areas,
    'phone.bottom': ['core.phone.dock', 'core.phone.tree', 'user.todo'],
    'phone.keys': ['core.phone.key.enter', 'core.phone.key.esc', 'user.split'],
  },
  items: {
    ...DEFAULT_UI_LAYOUT.items,
    'user.todo': { kind: 'panel', view: 'list', title: 'Todo', exec: ['./todo'] },
    'user.split': { kind: 'action', title: 'split', action: 'core.pane.split-right' },
  },
};

const labels = (root: HTMLElement, selector: string, attr: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.getAttribute(attr));

export const CustomizedSheetAndKeys: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 844 },
      description: {
        story:
          'The layout hides the menu view and puts the side pane first, then the tree and a `list` panel the user added; the key row holds enter, esc and a `user.split` key. Every view tab and key carries `data-item` and `data-area`; the keys share one row, each as tall as the others; the list draws the rows its script printed; a tap on `split` splits the pane, as the action does from a menu.',
      },
    },
  },
  render: () => (
    <FixtureProvider
      fixture={asFixture(phoneTwoTabs)}
      start="main-active"
      config={{ phoneLayout: true }}
      width={390}
      height={844}
      onAdapterReady={held.keep}
    >
      <TmuxyApp />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.key-row')).not.toBeNull(), {
      timeout: 8000,
    });
    storyApp().send({ type: 'UI_LAYOUT_RECEIVED', layout: LAYOUT });
    storyApp().send({
      type: 'UI_VALUES_RECEIVED',
      values: { 'user.todo': { text: '', rows: [{ label: 'ship it' }, { label: 'test it' }] } },
    });

    await waitFor(() =>
      expect(labels(canvasElement, '.phone-tab', 'data-item')).toEqual([
        'core.phone.dock',
        'core.phone.tree',
        'user.todo',
      ]),
    );
    for (const tab of canvasElement.querySelectorAll('.phone-tab')) {
      expect(tab.getAttribute('data-area')).toBe('phone.bottom');
      expect(box(tab).width).toBeGreaterThan(0);
    }
    expect(canvasElement.querySelector('.phone-tab[data-view="menu"]')).toBeNull();
    // The view picked before (the tree) is still in front.
    const bottom = canvasElement.querySelector('[data-testid="phone-bottom"]')!;
    expect(bottom.getAttribute('data-item')).toBe('core.phone.tree');

    const keys = [...canvasElement.querySelectorAll<HTMLElement>('.key-row-key')];
    expect(keys.map((k) => k.getAttribute('data-key-row'))).toEqual(['⏎', 'esc', 'split']);
    expect(keys.every((k) => k.getAttribute('data-area') === 'phone.keys')).toBe(true);
    const rects = keys.map(box);
    expect(new Set(rects.map((r) => Math.round(r.top))).size, 'one row').toBe(1);
    expect(new Set(rects.map((r) => Math.round(r.height))).size, 'one height').toBe(1);
    expect(rects.every((r) => r.width > 0)).toBe(true);

    await userEvent.click(canvasElement.querySelector('.phone-tab[data-item="user.todo"]')!);
    await waitFor(() => expect(bottom.getAttribute('data-item')).toBe('user.todo'));
    const list = canvasElement.querySelector('.phone-bottom [data-testid="sidebar-list"]')!;
    expect(list.getAttribute('data-area')).toBe('phone.bottom');
    const rows = [...list.querySelectorAll('[role="treeitem"]')];
    expect(rows.map((r) => r.textContent)).toEqual(['ship it', 'test it']);
    expect(box(rows[0]).height).toBeGreaterThan(0);

    const before = held.adapter!.commands.length;
    await userEvent.click(keys[2]);
    await waitFor(() =>
      expect(held.adapter!.commands.slice(before).some((c) => c.startsWith('split-window'))).toBe(
        true,
      ),
    );
    expect(ctx().phoneLayout).toBe(true);
  },
};

/** An empty `phone.keys` draws no row: the terminal and the sheet close up. */
export const NoKeyRow: Story = {
  render: () => (
    <FixtureProvider
      fixture={asFixture(phoneTwoTabs)}
      start="main-active"
      config={{ phoneLayout: true }}
      width={390}
      height={844}
    >
      <TmuxyApp />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.key-row')).not.toBeNull(), {
      timeout: 8000,
    });
    storyApp().send({
      type: 'UI_LAYOUT_RECEIVED',
      layout: { ...DEFAULT_UI_LAYOUT, areas: { ...DEFAULT_UI_LAYOUT.areas, 'phone.keys': [] } },
    });
    await waitFor(() => expect(canvasElement.querySelector('.key-row')).toBeNull());
    expect(box(canvasElement.querySelector('[data-testid="phone-bottom"]')).height).toBeGreaterThan(
      0,
    );
  },
};
