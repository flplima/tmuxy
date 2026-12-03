import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within, userEvent, waitFor } from 'storybook/test';
import { WindowTabs } from './WindowTabs';
import { FixtureProvider } from '../stories/FixtureHarness';
import { asFixture } from '../stories/fixtures/FixtureAdapter';
import panes from '../stories/fixtures/gen/panes.json';
import tabStates from '../stories/fixtures/gen/tab-states.json';

const PANES = asFixture(panes);
const TAB_STATES = asFixture(tabStates);
/** Closing `logs`, answered as tmux answered it. */
const CLOSE_LOGS = [{ match: /^kill-window -t @1\b/, to: 'logs-closed' }];

const meta: Meta<typeof WindowTabs> = {
  title: 'Components/WindowTabs',
  component: WindowTabs,
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof WindowTabs>;

export const Single: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={PANES} start="one">
      <WindowTabs />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = await waitFor(
      () => {
        const list = canvas.getAllByRole('tab');
        expect(list.length).toBeGreaterThanOrEqual(1);
        return list;
      },
      { timeout: 5000 },
    );
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');

    // A lone tab sits where every other tab sits, against the left of the strip.
    const strip = canvasElement.querySelector('.tab-list') as HTMLElement;
    const stripBox = strip.getBoundingClientRect();
    const tabBox = tabs[0].getBoundingClientRect();
    expect(tabBox.left - stripBox.left).toBeLessThan(stripBox.width / 4);

    // ...and it takes no hover background: there is nothing to switch to, and
    // on the desktop this tab is the window's drag handle.
    await userEvent.hover(tabs[0]);
    await waitFor(() => {
      expect(getComputedStyle(tabs[0]).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    });
  },
};

/** A tab of the strip by its title, and the slot at its end. */
function tabParts(canvasElement: HTMLElement, name: string) {
  const tab = [...canvasElement.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (el) => el.querySelector('.tab-name-label')?.textContent === name,
  );
  if (!tab) throw new Error(`no tab ${name}`);
  const slot = tab.querySelector<HTMLElement>('.tab-end')!;
  return {
    tab,
    slot,
    label: tab.querySelector<HTMLElement>('.tab-name-label')!,
    close: slot.querySelector<HTMLElement>('.tab-close')!,
    mark: slot.querySelector<HTMLElement>('.tab-mark'),
  };
}

const opacity = (el: Element) => Number(getComputedStyle(el).opacity);

/**
 * Every tab ends in one slot: its close button, dimmed at rest, or while
 * the tab has a state its state mark, the button waiting under it. The
 * colour on hovering the tab needs a real pointer, so the E2E holds it
 * (tests/2-layout-navigation-tab-close.test.js).
 */
export const CloseButtonAndState: Story = {
  render: () => (
    <FixtureProvider height={60} fixture={TAB_STATES} start="states" transitions={CLOSE_LOGS}>
      <WindowTabs />
    </FixtureProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelectorAll('[role="tab"]')).toHaveLength(4), {
      timeout: 5000,
    });

    // At rest, an idle tab, active or not, shows its close button at its
    // right end, after its title.
    for (const name of ['main', 'logs']) {
      const { tab, close, label, slot } = tabParts(canvasElement, name);
      expect(slot.hasAttribute('data-state')).toBe(false);
      expect(opacity(close)).toBe(1);
      const box = close.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(0);
      expect(box.left).toBeGreaterThanOrEqual(label.getBoundingClientRect().right);
      expect(tab.getBoundingClientRect().right - box.right).toBeLessThan(box.width);
      expect(slot.closest('[data-item]')).toHaveAttribute('data-item', 'core.tab.close-button');
      expect(slot.closest('[data-area]')).toHaveAttribute('data-area', 'tab.right');
    }
    // Dimmed: the strip's icon-button colour at half strength.
    const restColor = getComputedStyle(tabParts(canvasElement, 'logs').close).color;
    expect(restColor).toMatch(/^(rgba|color)\(.*0\.5\)$/);

    // A busy tab and a failing one show their state in that same slot, in
    // the same room, and the button waits under it, out of the pointer's way.
    const idleWidth = tabParts(canvasElement, 'logs').slot.getBoundingClientRect().width;
    for (const [name, state] of [
      ['build', 'working'],
      ['tests', 'error'],
    ] as const) {
      const { slot, close, mark } = tabParts(canvasElement, name);
      expect(slot).toHaveAttribute('data-state', state);
      expect(mark).not.toBeNull();
      expect(mark!.classList.contains(`is-${state}`)).toBe(true);
      expect(opacity(mark!)).toBe(1);
      expect(opacity(close)).toBe(0);
      expect(getComputedStyle(close).pointerEvents).toBe('none');
      expect(slot.getBoundingClientRect().width).toBeCloseTo(idleWidth, 1);
    }
    // The busy spinner is as quiet as a resting button; a failure keeps its
    // own colour. The active tab's spinner is the E2E's.
    const colorOf = (name: string) => getComputedStyle(tabParts(canvasElement, name).mark!).color;
    expect(colorOf('build')).toBe(restColor);
    expect(colorOf('tests')).not.toBe(restColor);

    // The left side is the tab's icon, never its state.
    expect(tabParts(canvasElement, 'build').tab.firstElementChild).not.toContainElement(
      tabParts(canvasElement, 'build').mark,
    );

    // A click on an inactive tab's button closes that tab, and the active
    // one stays active.
    await userEvent.click(tabParts(canvasElement, 'logs').close);
    await waitFor(() => expect(canvasElement.querySelectorAll('[role="tab"]')).toHaveLength(3), {
      timeout: 5000,
    });
    expect(tabParts(canvasElement, 'main').tab).toHaveAttribute('aria-selected', 'true');
  },
};
