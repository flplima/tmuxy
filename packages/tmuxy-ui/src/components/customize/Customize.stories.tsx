/**
 * The Customize widget in its tab, opened from View > Customize…, and the built-in presets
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
import customize from '../../stories/fixtures/gen/customize.json';
import minimal from '../../stories/fixtures/presets/minimal.gen.json';
import tmuxClassic from '../../stories/fixtures/presets/tmux-classic.gen.json';
import cockpit from '../../stories/fixtures/presets/cockpit.gen.json';
import { storyApp } from '../../stories/storyApp';
import { tabButton, waitForPreview } from '../../stories/tabPreviewHelpers';
import { DEFAULT_UI_LAYOUT } from '../../domain/ui/defaultLayout';
import type { UiLayout } from '../../domain/ui/layout';

const PANES = asFixture(panes);
const CUSTOMIZE = asFixture(customize);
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

/**
 * One pane; the View menu's Customize… opens the recorded Customize tab (the
 * command the app sends is the one the recording was made with).
 */
const CustomizeApp = ({ start }: { start: 'closed' | 'open' }) => (
  <FixtureProvider
    height={520}
    fixture={{ ...CUSTOMIZE, hostname: 'gaphs04' }}
    start={start}
    transitions={[{ match: /^if-shell -F .*tmuxy-widget-customize/, to: 'open' }]}
    onAdapterReady={held.keep}
  >
    <TmuxyApp />
  </FixtureProvider>
);

/** The Customize panel, drawn inside its widget pane's box. */
async function customizePanel(root: HTMLElement): Promise<HTMLElement> {
  return waitFor(
    () => {
      const panel = within(root).getByTestId('customize-panel');
      const pane = panel.closest<HTMLElement>('[role="group"][aria-label^="Widget pane"]');
      expect(pane).not.toBeNull();
      const inner = panel.getBoundingClientRect();
      const box = pane!.getBoundingClientRect();
      expect(inner.width).toBeGreaterThan(0);
      expect(inner.left).toBeGreaterThanOrEqual(box.left);
      expect(inner.right).toBeLessThanOrEqual(box.right);
      expect(inner.top).toBeGreaterThanOrEqual(box.top);
      expect(inner.bottom).toBeLessThanOrEqual(box.bottom);
      return panel;
    },
    { timeout: 8000 },
  );
}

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
 * View > Customize… opens a tab named Customize whose pane is the panel. It
 * lists each area's items; Hide, Up and Move send the edit `tmuxy ui
 * hide`/`move` make, and an item `ui.toml` pins has no buttons. Escape leaves
 * the pane where it is: it closes as a pane does.
 */
export const Panel: Story = {
  render: () => <CustomizeApp start="closed" />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, { ...DEFAULT_UI_LAYOUT, pinned: ['core.status.session'] });
    storyApp().send({ type: 'OPEN_CUSTOMIZE' });
    const panel = await customizePanel(canvasElement);
    await waitFor(() =>
      expect(
        within(canvasElement).getByRole('tab', { name: /^Tab \d+: Customize \(active\)$/ }),
      ).toBeVisible(),
    );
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
    expect(within(canvasElement).getByTestId('customize-panel')).toBeVisible();
  },
};

/** Where each placed row's controls sit, rounded to the pixel. */
function controlColumns(panel: HTMLElement) {
  const rows = [...panel.querySelectorAll<HTMLElement>('.customize-list > .customize-row')];
  const left = (el: Element | null) => (el ? Math.round(el.getBoundingClientRect().left) : null);
  const distinct = (values: (number | null)[]) => [
    ...new Set(values.filter((v): v is number => v !== null)),
  ];
  const moves = rows.map((row) => row.querySelector('.customize-move'));
  return {
    move: distinct(moves.map(left)),
    moveWidth: distinct(moves.map((m) => (m ? Math.round(m.getBoundingClientRect().width) : null))),
    last: distinct(rows.map((row) => left(row.querySelector('[data-slot="last"]')))),
    // Whether each row's controls sit on a line of their own, under its name.
    ownLine: distinct(
      rows.map((row) => {
        const title = row.querySelector('.customize-title')!.getBoundingClientRect();
        const controls = row.querySelector('.customize-controls')!.getBoundingClientRect();
        return controls.top >= title.bottom - 1 ? 1 : 0;
      }),
    ),
  };
}

/**
 * Every row's controls in shared columns, wide or phone-narrow (where every
 * row puts them on a line of their own, not just the long ones), and the
 * "Move to…" select drawn in the theme's colours, light or dark: a native
 * select in WebKitGTK paints its own light face under the theme's light text.
 */
export const ControlsLineUp: Story = {
  render: () => <CustomizeApp start="closed" />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, DEFAULT_UI_LAYOUT);
    storyApp().send({ type: 'OPEN_CUSTOMIZE' });
    const panel = await customizePanel(canvasElement);
    await waitFor(() =>
      expect(panel.querySelectorAll('.customize-move').length).toBeGreaterThan(5),
    );

    const wide = controlColumns(panel);
    expect(wide.move).toHaveLength(1);
    expect(wide.moveWidth).toHaveLength(1);
    expect(wide.last).toHaveLength(1);
    expect(wide.ownLine).toEqual([0]);

    panel.style.width = '340px';
    try {
      await waitFor(() => expect(controlColumns(panel).ownLine).toEqual([1]));
      const narrow = controlColumns(panel);
      expect(narrow.move).toHaveLength(1);
      expect(narrow.last).toHaveLength(1);
    } finally {
      panel.style.width = '';
    }

    const html = document.documentElement;
    const before = html.className;
    try {
      for (const mode of ['dark', 'light']) {
        html.classList.remove('theme-dark', 'theme-light');
        html.classList.add(`theme-${mode}`);
        const select = getComputedStyle(panel.querySelector('.customize-move')!);
        expect({ mode, appearance: select.appearance, color: select.color }).toEqual({
          mode,
          appearance: 'none',
          color: getComputedStyle(panel).color,
        });
        expect(select.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(panel).colorScheme).toBe(mode);
      }
    } finally {
      html.className = before;
    }
  },
};

/**
 * Resting on the Customize tab: the app draws the widget, so its pane has no
 * screen for the card to scale. The card shows the widget's cog and title,
 * readable, inside the pane's box, never an empty picture.
 */
export const TabPreviewShowsTheWidget: Story = {
  render: () => <CustomizeApp start="open" />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, DEFAULT_UI_LAYOUT);
    await customizePanel(canvasElement);
    const tab = tabButton(canvasElement, 'Customize');
    await userEvent.hover(tab);
    const card = await waitForPreview(tab.dataset.windowId);
    await waitFor(() => {
      const mark = card.querySelector<HTMLElement>('[data-testid="tab-shot-widget"]');
      expect(mark, 'the card drew no widget mark').not.toBeNull();
      const box = mark!.closest('.tab-overview-box')!.getBoundingClientRect();
      const title = mark!.querySelector('.tab-shot-widget-title')!.getBoundingClientRect();
      const icon = mark!.querySelector('.tab-shot-widget-icon')!.getBoundingClientRect();
      expect(mark!.textContent).toContain('Customize');
      for (const r of [title, icon]) {
        expect(r.height).toBeGreaterThan(8);
        expect(r.left).toBeGreaterThanOrEqual(box.left);
        expect(r.right).toBeLessThanOrEqual(box.right);
        expect(r.top).toBeGreaterThanOrEqual(box.top);
        expect(r.bottom).toBeLessThanOrEqual(box.bottom);
      }
    });
  },
};

/** A pointer event of the mouse (pointer 1, always live, so the grip can capture it). */
const mouse = (type: string, x: number, y: number) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  });

const centre = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Press the grip, travel past the threshold, and hold the row at (x, y). */
function holdAt(grip: HTMLElement, x: number, y: number) {
  const from = centre(grip);
  grip.dispatchEvent(mouse('pointerdown', from.x, from.y));
  grip.dispatchEvent(mouse('pointermove', from.x + 4, from.y + 10));
  grip.dispatchEvent(mouse('pointermove', x, y));
}

/**
 * Drag Host by its grip: over the status line's left list the line shows
 * where it lands, the row held is dimmed, a top-bar list (which a status
 * built-in cannot go to) is dimmed as refusing it. Escape lets go with no
 * edit; a drop sends the one `move` `tmuxy ui move --after` sends. It ends
 * held, mid-drag, for the eye.
 */
export const Dragging: Story = {
  render: () => <CustomizeApp start="open" />,
  play: async ({ canvasElement }) => {
    await withLayout(canvasElement, DEFAULT_UI_LAYOUT);
    const panel = await customizePanel(canvasElement);
    const area = (id: string) => panel.querySelector<HTMLElement>(`[data-customize-area="${id}"]`)!;
    const hostRow = () =>
      area('status.right').querySelector('[data-customize-item="core.status.host"]')!;
    const grip = within(hostRow() as HTMLElement).getByRole('button', { name: 'Drag Host' });
    const hints = area('status.left').querySelector('[data-customize-item="core.status.hints"]')!;
    const said = panel.querySelector('[aria-live]')!;
    const overHints = () => {
      const r = hints.getBoundingClientRect();
      holdAt(grip, r.left + 40, r.bottom - 2);
    };
    const heldOverLeft = () =>
      waitFor(() => {
        const line = area('status.left').querySelector('.customize-drop-line');
        expect(shown(line)).toBe(true);
        expect(line!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          hints.getBoundingClientRect().bottom - 2,
        );
        expect(getComputedStyle(hostRow()).opacity).toBe('0.4');
        expect(area('topbar.left').dataset.drop).toBe('refuses');
        expect(getComputedStyle(area('topbar.left')).opacity).toBe('0.4');
        expect(said).toHaveTextContent('Drop Host in status.left at place 2.');
      });

    overHints();
    await heldOverLeft();
    const menu = area('topbar.left').querySelector('[data-customize-item]')!;
    grip.dispatchEvent(mouse('pointermove', centre(menu).x, centre(menu).y));
    await waitFor(() => expect(said).toHaveTextContent('topbar.left does not take Host.'));
    expect(panel.querySelector('.customize-drop-line')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(panel.querySelector('[data-held]')).toBeNull());
    grip.dispatchEvent(mouse('pointerup', centre(menu).x, centre(menu).y));
    expect(within(canvasElement).getByTestId('customize-panel')).toBeVisible();
    expect(held.adapter!.layoutEdits).toEqual([]);

    overHints();
    await heldOverLeft();
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    const at = hints.getBoundingClientRect();
    grip.dispatchEvent(mouse('pointerup', at.left + 40, at.bottom - 2));
    await waitFor(() =>
      expect(held.adapter!.layoutEdits).toEqual([
        { op: 'move', id: 'core.status.host', area: 'status.left', after: 'core.status.hints' },
      ]),
    );
    overHints();
    await heldOverLeft();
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
