import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within, waitFor } from 'storybook/test';
import { TmuxStatusBar } from './TmuxStatusBar';
import { ActivityInbox } from './ActivityInbox';
import type { ActivityRow } from '../domain/activity';
import { PANE_STATE_GLYPH } from '../domain/paneState';
import { pid, wid } from '../test/wire';
import { FixtureProvider } from '../stories/FixtureHarness';
import { asFixture } from '../stories/fixtures/FixtureAdapter';
import panes from '../stories/fixtures/gen/panes.json';
import { storyApp } from '../stories/storyApp';
import type { AppHandle } from '../machines/testView';
import type { UiItem, UiLayout } from '../domain/ui/layout';
import { DEFAULT_UI_LAYOUT } from '../domain/ui/defaultLayout';

type AppEvent = Parameters<AppHandle['send']>[0];

const PANES = asFixture(panes);

const meta: Meta<typeof TmuxStatusBar> = {
  title: 'Components/TmuxStatusBar',
  component: TmuxStatusBar,
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof TmuxStatusBar>;

export const Default: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={{ ...PANES, hostname: 'gaphs04' }} start="one">
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    // The host segment names the machine the server greeted us from, not
    // the address the page was opened at.
    const host = bar.querySelector('.statusline-host');
    expect(host).not.toBeNull();
    expect(host).toHaveClass('statusline-clickable');
    await waitFor(() => expect(host).toHaveTextContent('gaphs04'));
  },
};

export const Demo: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={PANES} start="one" config={{ isDemo: true }}>
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'With `isDemo`, the hostname / session segments lose their click handlers (no SSH or session switcher in the demo site).',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    const host = bar.querySelector('.statusline-host');
    expect(host).not.toBeNull();
    expect(host).not.toHaveClass('statusline-clickable');
    expect(host).toHaveTextContent(/demo@localhost/);
  },
};

const barBox = (canvasElement: HTMLElement) => {
  const bar = canvasElement.querySelector(
    '[data-testid="tmux-status-bar"], [data-testid="tmux-command-mode"]',
  );
  const box = bar?.getBoundingClientRect();
  return box ? { top: box.top, height: box.height } : null;
};

/** Left to its content, the bar moved by a few pixels on every prefix press. */
export const SameHeightInEveryMode: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={PANES} start="one">
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    const send = (event: AppEvent) => storyApp().send(event);
    const normal = barBox(canvasElement);
    expect(normal?.height).toBeGreaterThan(0);

    const states: Array<[string, AppEvent, string]> = [
      ['prefix', { type: 'PREFIX_MODE_CHANGE', active: true }, 'prefix'],
      ['pane table', { type: 'KEY_TABLE_CHANGE', table: 'pane' }, 'pane'],
    ];
    for (const [name, event, mode] of states) {
      send(event);
      await waitFor(() =>
        expect(canvasElement.querySelector(`[data-key-mode="${mode}"]`)).not.toBeNull(),
      );
      expect(barBox(canvasElement), name).toEqual(normal);
    }
    send({ type: 'KEY_TABLE_CHANGE', table: null });
    send({ type: 'PREFIX_MODE_CHANGE', active: false });

    send({ type: 'OPEN_COMMAND_PROMPT', prompt: null, initial: '', template: null });
    await waitFor(() => expect(canvas.getByTestId('tmux-command-mode')).toBeInTheDocument());
    expect(barBox(canvasElement), 'command prompt').toEqual(normal);
    send({ type: 'COMMAND_MODE_CANCEL' });
    await waitFor(() => expect(canvas.getByTestId('tmux-status-bar')).toBeInTheDocument());
    expect(barBox(canvasElement), 'back to normal').toEqual(normal);
  },
};

const row = (pane: string, state: ActivityRow['state'], session = 'work'): ActivityRow => ({
  paneId: pid(pane),
  windowId: wid('@4'),
  session,
  tab: 'main',
  tabIndex: 0,
  state,
  name: 'claude',
  said: '',
});

const rectOf = (el: Element) => el.getBoundingClientRect();

/** The counts sit at the line's right end, left of the host, only for what is above zero. */
export const InboxCounts: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={{ ...PANES, hostname: 'gaphs04' }} start="one">
      <TmuxStatusBar />
      <ActivityInbox />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    expect(canvas.queryByTestId('statusline-inbox')).toBeNull();

    storyApp().send({
      type: 'ACTIVITY_LOADED',
      rows: [row('%7', 'needs-input', 'play'), row('%8', 'error'), row('%9', 'error')],
    });
    const chip = await waitFor(() => canvas.getByTestId('statusline-inbox'));
    expect(chip).toHaveAccessibleName('1 pane needs you, 2 failed');
    const waiting = canvas.getByTestId('statusline-inbox-waiting');
    const failed = canvas.getByTestId('statusline-inbox-failed');
    expect(waiting).toHaveTextContent(`${PANE_STATE_GLYPH['needs-input']}1`);
    expect(failed).toHaveTextContent(`${PANE_STATE_GLYPH.error}2`);
    // The pane marks' own icons in the terminal font, in the line's colour
    // like the numbers, never a colour emoji.
    expect(chip.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    const waitingIcon = waiting.querySelector('.pane-state-mark')!;
    const failedIcon = failed.querySelector('.pane-state-mark')!;
    const colourOf = (el: Element) => getComputedStyle(el).color;
    expect(colourOf(waitingIcon)).toBe(colourOf(chip));
    expect(colourOf(failedIcon)).toBe(colourOf(chip));
    expect(rectOf(waitingIcon).width).toBeGreaterThan(0);
    expect(rectOf(waitingIcon).right).toBeLessThanOrEqual(rectOf(failedIcon).left);
    const host = canvasElement.querySelector('.statusline-host')!;
    expect(rectOf(chip).width).toBeGreaterThan(0);
    expect(rectOf(chip).right).toBeLessThanOrEqual(rectOf(host).left);

    storyApp().send({ type: 'ACTIVITY_LOADED', rows: [row('%8', 'error')] });
    await waitFor(() => expect(canvas.queryByTestId('statusline-inbox-waiting')).toBeNull());
    expect(canvas.getByTestId('statusline-inbox')).toHaveAccessibleName('1 failed');

    storyApp().send({ type: 'ACTIVITY_LOADED', rows: [row('%8', 'working')] });
    await waitFor(() => expect(canvas.queryByTestId('statusline-inbox')).toBeNull());
  },
};

/** More than one counted pane: a click opens the inbox. */
export const InboxCountsOpenTheInbox: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={PANES} start="one">
      <TmuxStatusBar />
      <ActivityInbox />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    storyApp().send({
      type: 'ACTIVITY_LOADED',
      rows: [row('%7', 'needs-input', 'play'), row('%8', 'error')],
    });
    (await waitFor(() => canvas.getByTestId('statusline-inbox'))).click();
    await waitFor(() => expect(canvas.getByTestId('activity-inbox')).toBeInTheDocument());
    storyApp().send({ type: 'TOGGLE_ACTIVITY' });
    await waitFor(() => expect(canvas.queryByTestId('activity-inbox')).toBeNull());
  },
};

/** On a phone's width both counts and the host still fit the line. */
export const InboxCountsOnAPhone: Story = {
  render: () => (
    <FixtureProvider
      width={390}
      height={60}
      fixture={{ ...PANES, hostname: 'gaphs04' }}
      start="one"
    >
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    // A phone's width hides the hints by media query; the story's viewport is
    // wider than that, so it hides them the same way.
    const phoneRule = document.createElement('style');
    phoneRule.textContent = '.statusline-hints { display: none; }';
    document.head.append(phoneRule);
    storyApp().send({
      type: 'ACTIVITY_LOADED',
      rows: [row('%7', 'needs-input', 'play'), row('%8', 'error')],
    });
    const chip = await waitFor(() => canvas.getByTestId('statusline-inbox'));
    const bar = rectOf(canvas.getByTestId('tmux-status-bar'));
    const session = rectOf(canvasElement.querySelector('.statusline-session')!);
    expect(rectOf(chip).left).toBeGreaterThanOrEqual(bar.left);
    expect(session.right).toBeLessThanOrEqual(bar.right);
    expect(rectOf(chip).height).toBeLessThanOrEqual(bar.height);
    phoneRule.remove();
  },
};

/** The defaults with `areas` and `items` of a user's layer over them. */
const userLayout = (
  areas: Record<string, readonly string[]>,
  items: Record<string, UiItem> = {},
): UiLayout => ({
  areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
  items: { ...DEFAULT_UI_LAYOUT.items, ...items },
  pinned: [],
  pinnedAreas: [],
});

/** Drawn on the line: within its width, its middle on the row (the segments' padding is clipped). */
const inside = (inner: DOMRect, outer: DOMRect) =>
  inner.width > 0 &&
  inner.left >= outer.left &&
  inner.right <= outer.right &&
  (inner.top + inner.bottom) / 2 >= outer.top &&
  (inner.top + inner.bottom) / 2 <= outer.bottom;

/**
 * A layout that moves the session left, hides the host, and adds a `text`,
 * an `exec` and an `action` item: each drawn in its area, inside the line,
 * with the attributes a theme reads, and an unsafe class left off.
 */
export const CustomItems: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={{ ...PANES, hostname: 'gaphs04' }} start="one">
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    storyApp().send({
      type: 'UI_LAYOUT_RECEIVED',
      layout: userLayout(
        {
          'status.left': ['core.status.session', 'user.cmd'],
          'status.right': ['user.battery', 'user.bad', 'user.new-tab', 'core.status.inbox'],
        },
        {
          'user.cmd': { kind: 'text', text: '#{pane_current_command}' },
          'user.battery': { kind: 'exec', exec: ['./battery.sh'] },
          'user.bad': { kind: 'exec', exec: ['./bad.sh'] },
          'user.new-tab': { kind: 'action', action: 'core.tab.new', title: 'New Tab' },
        },
      ),
    });
    storyApp().send({ type: 'TEXT_ITEMS_LOADED', values: { 'user.cmd': 'vim' } });
    storyApp().send({
      type: 'UI_VALUES_RECEIVED',
      values: {
        'user.battery': { text: '81%', tooltip: 'charging', class: 'ok', percentage: 81 },
        'user.bad': { text: '<b>x</b>', class: 'x" onclick="y' },
      },
    });
    const item = (id: string) =>
      waitFor(() => {
        const el = canvasElement.querySelector<HTMLElement>(`[data-item="${id}"]`);
        expect(el).not.toBeNull();
        return el!;
      });
    // The layout's own items exist only once it has landed; the session
    // is drawn again in its new area then, so it is read after them.
    const newTab = await item('user.new-tab');
    const cmd = await item('user.cmd');
    const battery = await item('user.battery');
    const bad = await item('user.bad');
    const session = await item('core.status.session');
    const bar = rectOf(canvas.getByTestId('tmux-status-bar'));
    for (const el of [session, cmd, battery, bad, newTab]) {
      expect(inside(rectOf(el), bar), el.dataset.item).toBe(true);
    }
    expect(session.dataset.area).toBe('status.left');
    expect(rectOf(session).right).toBeLessThanOrEqual(rectOf(cmd).left);
    expect(cmd).toHaveTextContent('vim');
    expect(battery).toHaveTextContent('81%');
    expect(battery.dataset.area).toBe('status.right');
    expect(battery.dataset.class).toBe('ok');
    expect(battery.title).toBe('charging');
    expect(bad.textContent).toBe('<b>x</b>');
    expect(bad.querySelector('b')).toBeNull();
    expect(bad.hasAttribute('data-class')).toBe(false);
    expect(newTab).toHaveAccessibleName('New Tab');
    expect(canvasElement.querySelector('.statusline-host')).toBeNull();
    expect(canvasElement.querySelector('[data-item="core.status.hints"]')).toBeNull();
  },
};

/** Every area emptied: no line at all, so the terminal gets the row. */
export const NoAreasNoLine: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={PANES} start="one">
      <TmuxStatusBar />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => canvas.getByTestId('tmux-status-bar'), { timeout: 5000 });
    storyApp().send({
      type: 'UI_LAYOUT_RECEIVED',
      layout: userLayout({ 'status.left': [], 'status.center': [], 'status.right': [] }),
    });
    await waitFor(() => expect(canvas.queryByTestId('tmux-status-bar')).toBeNull());
  },
};
