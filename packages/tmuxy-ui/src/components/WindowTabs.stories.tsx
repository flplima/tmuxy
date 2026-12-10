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

/** A tab of the strip by its title: its icon, state mark, title and close button. */
function tabParts(canvasElement: HTMLElement, name: string) {
  const tab = [...canvasElement.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (el) => el.querySelector('.tab-name-label')?.textContent === name,
  );
  if (!tab) throw new Error(`no tab ${name}`);
  return {
    tab,
    icon: tab.querySelector<HTMLElement>('.tab-icon')!,
    label: tab.querySelector<HTMLElement>('.tab-name-label')!,
    close: tab.querySelector<HTMLElement>('.tab-close')!,
    mark: tab.querySelector<HTMLElement>('.tab-mark'),
  };
}

const opacity = (el: Element) => Number(getComputedStyle(el).opacity);
const rect = (el: Element) => el.getBoundingClientRect();

/** The element a click at the middle of `el` lands on is `el` or inside it. */
function takesTheClick(el: HTMLElement) {
  const box = rect(el);
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return hit !== null && el.contains(hit);
}

/**
 * Every tab ends in its close button, dimmed at rest and there whatever the
 * tab is doing. While the tab has a state, its state mark takes the tab's
 * icon's place at its start, in the icon's own box. The colour on hovering
 * the tab needs a real pointer, so the E2E holds it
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

    // Every tab, idle or not, active or not, shows its close button at its
    // right end, after its title, and a click there lands on it.
    for (const name of ['main', 'logs', 'build', 'tests']) {
      const { tab, close, label } = tabParts(canvasElement, name);
      expect(opacity(close)).toBe(1);
      expect(getComputedStyle(close).visibility).toBe('visible');
      const box = rect(close);
      expect(box.width).toBeGreaterThan(0);
      expect(box.left).toBeGreaterThanOrEqual(rect(label).right);
      expect(box.right).toBeLessThanOrEqual(rect(tab).right);
      expect(rect(tab).right - box.right).toBeLessThan(box.width);
      expect(takesTheClick(close)).toBe(true);
      expect(close.closest('[data-item]')).toHaveAttribute('data-item', 'core.tab.close-button');
      expect(close.closest('[data-area]')).toHaveAttribute('data-area', 'tab.right');
    }
    // Dimmed: the strip's icon-button colour at half strength.
    const restColor = getComputedStyle(tabParts(canvasElement, 'logs').close).color;
    expect(restColor).toMatch(/^(rgba|color)\(.*0\.5\)$/);
    expect(getComputedStyle(tabParts(canvasElement, 'build').close).color).toBe(restColor);

    // An idle tab shows its icon at its start and no mark.
    for (const name of ['main', 'logs']) {
      const { icon, mark, label } = tabParts(canvasElement, name);
      expect(mark).toBeNull();
      expect(getComputedStyle(icon).visibility).toBe('visible');
      expect(rect(icon).width).toBeGreaterThan(0);
      expect(rect(icon).right).toBeLessThanOrEqual(rect(label).left);
    }

    // A busy tab and a failing one show their state where the icon was, in
    // the icon's own box, before the title; the icon waits under it.
    const iconWidth = rect(tabParts(canvasElement, 'logs').icon).width;
    for (const [name, state] of [
      ['build', 'working'],
      ['tests', 'error'],
    ] as const) {
      const { tab, icon, mark, label } = tabParts(canvasElement, name);
      expect(mark).not.toBeNull();
      expect(mark!.classList.contains(`is-${state}`)).toBe(true);
      expect(mark!.closest('[data-item]')).toHaveAttribute('data-item', 'core.tab.icon');
      expect(opacity(mark!)).toBe(1);
      expect(getComputedStyle(icon).visibility).toBe('hidden');
      expect(rect(icon).width).toBeCloseTo(iconWidth, 1);
      expect(rect(mark!).left).toBeCloseTo(rect(icon).left, 1);
      expect(rect(mark!).width).toBeCloseTo(rect(icon).width, 1);
      expect(rect(mark!).left).toBeGreaterThanOrEqual(rect(tab).left);
      expect(rect(mark!).right).toBeLessThanOrEqual(rect(label).left);
    }
    // The busy spinner is the colour of its tab's name, as the icon is; a
    // failure keeps its own colour.
    const colorOf = (name: string) => getComputedStyle(tabParts(canvasElement, name).mark!).color;
    const nameColor = (name: string) => getComputedStyle(tabParts(canvasElement, name).label).color;
    expect(colorOf('build')).toBe(nameColor('build'));
    expect(colorOf('tests')).not.toBe(nameColor('tests'));

    // A click on an inactive tab's button closes that tab, and the active
    // one stays active.
    await userEvent.click(tabParts(canvasElement, 'logs').close);
    await waitFor(() => expect(canvasElement.querySelectorAll('[role="tab"]')).toHaveLength(3), {
      timeout: 5000,
    });
    expect(tabParts(canvasElement, 'main').tab).toHaveAttribute('aria-selected', 'true');
  },
};
