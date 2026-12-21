/**
 * Opening, clicking, "+", ✕ and dragging a slot are
 * tests/2-layout-navigation-overview.test.js, end to end; these are the
 * layout of the grid and the motion out of a card.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { appContext, storyApp } from '../stories/storyApp';
import { stripTabs } from '../domain/windows';
import { expect, within, userEvent, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureApp, FixtureProvider } from '../stories/FixtureHarness';
import { asFixture } from '../stories/fixtures/FixtureAdapter';
import { APPEARANCE } from '../stories/animationStoryHelpers';
import { box, ctx, phoneGridSettled } from '../stories/phoneStoryHelpers';
import tabsFixture from '../stories/fixtures/gen/tabs.json';
import manyTabs from '../stories/fixtures/gen/many-tabs.json';
import phoneTwoTabs from '../stories/fixtures/gen/phone-two-tabs.json';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Tab Overview',
  component: FixtureApp,
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const tabs = () => stripTabs(appContext().windows).sort((a, b) => a.index - b.index);

async function waitForOverview(open: boolean): Promise<HTMLElement | null> {
  return waitFor(
    () => {
      const el = document.querySelector<HTMLElement>('[data-testid="tab-overview"]');
      if (Boolean(el) !== open) throw new Error(`overview ${open ? 'not open' : 'still open'}`);
      return el;
    },
    { timeout: 8000 },
  );
}

const cards = (grid: HTMLElement) => [...grid.querySelectorAll<HTMLElement>('.tab-overview-slot')];

function firstRowCount(grid: HTMLElement): number {
  const all = cards(grid);
  const top = all[0].getBoundingClientRect().top;
  return all.filter((c) => Math.abs(c.getBoundingClientRect().top - top) < 2).length;
}

function onScreen(card: HTMLElement, grid: HTMLElement): boolean {
  const c = card.getBoundingClientRect();
  const g = grid.getBoundingClientRect();
  return c.top >= g.top - 1 && c.bottom <= g.bottom + 1;
}

export const ColumnsFromConfigAndScrolling: Story = {
  tags: ['nightly'],
  args: { fixture: asFixture(manyTabs), start: 'last-active' },
  parameters: {
    docs: {
      description: {
        story:
          'Each row of the overview holds `@tmuxy-tab-overview-cols` cards: 3 when the config says nothing, and whatever `set -g @tmuxy-tab-overview-cols N` pushes with the appearance. Twelve tabs in rows of three are taller than the view, so the grid scrolls vertically: it opens scrolled to the current tab, the arrow keys scroll it to keep the cursor’s card on screen, and the live pane grid stays on its card through every scroll and reflow.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane/i }, { timeout: 8000 });
    await waitFor(() => expect(tabs()).toHaveLength(12), { timeout: 8000 });
    const user = userEvent.setup({ delay: 5 });

    await user.keyboard('{Control>}0{/Control}');
    const overview = (await waitForOverview(true)) as HTMLElement;
    const grid = overview.querySelector('.tab-overview-grid') as HTMLElement;

    // No appearance has been pushed yet: the default.
    await waitFor(() => expect(firstRowCount(grid)).toBe(3));

    // 13 cards (12 tabs and "+") in rows of three; the current tab is the last.
    expect(getComputedStyle(grid).overflowY).toBe('auto');
    expect(grid.scrollHeight).toBeGreaterThan(grid.clientHeight + 100);
    const current = overview.querySelector('.tab-overview-slot.is-active') as HTMLElement;
    expect(current.dataset.windowId).toBe(tabs()[11].id);
    const first = cards(grid)[0];
    await waitFor(() => {
      expect(grid.scrollTop).toBeGreaterThan(0);
      expect(onScreen(current, grid)).toBe(true);
    });
    expect(onScreen(first, grid)).toBe(false);

    const layout = document.querySelector('.pane-container > .pane-layout') as HTMLElement;
    const frame = current.querySelector('.tab-overview-frame') as HTMLElement;
    const followsCard = () =>
      waitFor(() => {
        const f = frame.getBoundingClientRect();
        const l = layout.getBoundingClientRect();
        expect(Math.abs(l.top - f.top)).toBeLessThan(2);
        expect(Math.abs(l.left - f.left)).toBeLessThan(2);
        expect(Math.abs(l.width - f.width)).toBeLessThan(2);
      });
    await followsCard();

    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    await waitFor(() => {
      expect(grid.scrollTop).toBeLessThan(2);
      expect(onScreen(first, grid)).toBe(true);
    });
    expect(cards(grid)[2].classList.contains('is-selected')).toBe(true);
    expect(onScreen(current, grid)).toBe(false);
    await followsCard();

    for (const cols of [5, 2]) {
      storyApp().send({
        type: 'THEME_SETTINGS_RECEIVED',
        theme: 'default',
        mode: 'dark',
        appearance: { ...APPEARANCE, tabOverviewCols: cols },
      });
      await waitFor(() => expect(firstRowCount(grid)).toBe(cols));
      await followsCard();
    }

    await user.keyboard('{Escape}');
    await waitForOverview(false);
  },
};

export const OpensOutOfTheSlotYouClicked: Story = {
  tags: ['nightly'],
  args: {
    fixture: asFixture(tabsFixture),
    start: 'logs-active',
    transitions: [{ match: /^select-window -t @0$/, to: 'main-active' }],
  },
  parameters: {
    docs: {
      description: {
        story:
          'The live grid is scaled into a card while the overview is open, and clicking a card grows it back out. It has to grow out of the card you CLICKED: the target used to follow the tab that was current, so opening another tab expanded the grid from the wrong side of the screen, which reads as a jump rather than as that card opening. Sampled per paint — the grid starts at the clicked card’s box, is drawn at sizes in between, and ends filling the container.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane/i }, { timeout: 8000 });
    const user = userEvent.setup({ delay: 5 });

    await user.keyboard('{Control>}0{/Control}');
    const overview = (await waitForOverview(true)) as HTMLElement;
    const layout = document.querySelector('.pane-container > .pane-layout') as HTMLElement;

    // Let the zoom-out settle, so the grid is parked in the CURRENT tab's card.
    const current = appContext().activeWindowId;
    const currentCard = overview.querySelector(
      `[data-testid="tab-overview-slot-${current}"] .tab-overview-frame`,
    ) as HTMLElement;
    await waitFor(() => {
      const f = currentCard.getBoundingClientRect();
      const l = layout.getBoundingClientRect();
      expect(Math.abs(l.left - f.left)).toBeLessThan(2);
    });

    const other = tabs().find((w) => w.id !== current)!;
    const otherCard = overview.querySelector(
      `[data-testid="tab-overview-slot-${other.id}"] .tab-overview-frame`,
    ) as HTMLElement;
    const otherBox = otherCard.getBoundingClientRect();
    // The two cards really are in different places, or this proves nothing.
    expect(Math.abs(otherBox.left - currentCard.getBoundingClientRect().left)).toBeGreaterThan(20);

    const boxes: DOMRect[] = [];
    let sampling = true;
    const frame = () => {
      boxes.push(layout.getBoundingClientRect());
      if (sampling) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    await user.click(
      overview.querySelector(`[data-testid="tab-overview-slot-${other.id}"]`) as HTMLElement,
    );
    await waitForOverview(false);
    await waitFor(() => expect(appContext().activeWindowId).toBe(other.id));
    await waitFor(() => expect(getComputedStyle(layout).transform).toBe('none'));
    sampling = false;

    // The frame before the width first climbs is where the grid grew out of.
    // Both cards are the same size, so only the position tells them apart.
    const growthAt = boxes.findIndex((b) => b.width > otherBox.width + 8);
    expect(growthAt, 'the grid never grew').toBeGreaterThan(0);
    const origin = boxes[growthAt - 1];
    expect(
      Math.abs(origin.left - otherBox.left),
      `grew from x=${Math.round(origin.left)}, clicked card is at x=${Math.round(otherBox.left)}`,
    ).toBeLessThan(6);

    const full = boxes[boxes.length - 1].width;
    expect(full).toBeGreaterThan(otherBox.width * 2);
    const between = boxes.filter((b) => b.width > otherBox.width + 8 && b.width < full - 8);
    expect(between.length).toBeGreaterThan(0);
  },
};

const basePhone = asFixture(phoneTwoTabs);
const phoneMain = basePhone.states['main-active'];
const phoneOverviewFixture = {
  ...basePhone,
  states: {
    'main-active': {
      ...phoneMain,
      windows: phoneMain.windows.map((w, i) =>
        i === 1 ? { ...w, name: 'very-long-workspace-tab-name-that-must-truncate' } : w,
      ),
    },
  },
};

function assertPhoneSlotHeader(slot: HTMLElement, gridRect: DOMRect) {
  const card = box(slot);
  expect(card.width).toBeGreaterThan(0);
  expect(card.height).toBeGreaterThan(0);
  expect(card.left).toBeGreaterThanOrEqual(gridRect.left - 1);
  expect(card.right).toBeLessThanOrEqual(gridRect.right + 1);

  const header = slot.querySelector<HTMLElement>('.tab-overview-slot-header')!;
  const label = slot.querySelector<HTMLElement>('.tab-overview-slot-label')!;
  const headerRect = box(header);
  const labelRect = box(label);

  expect(parseFloat(getComputedStyle(header).fontSize)).toBeGreaterThanOrEqual(12);
  expect(parseFloat(getComputedStyle(label).fontSize)).toBeGreaterThanOrEqual(12);
  expect(headerRect.height).toBeGreaterThanOrEqual(28);
  expect(labelRect.width).toBeGreaterThan(0);
  expect(labelRect.height).toBeGreaterThan(0);
  expect(labelRect.left).toBeGreaterThanOrEqual(headerRect.left - 1);
  expect(labelRect.right).toBeLessThanOrEqual(headerRect.right + 1);
  expect(labelRect.top).toBeGreaterThanOrEqual(headerRect.top - 1);
  expect(labelRect.bottom).toBeLessThanOrEqual(headerRect.bottom + 1);

  const close = slot.querySelector<HTMLElement>('.tab-overview-slot-close');
  if (close) {
    const closeRect = box(close);
    expect(closeRect.width).toBeGreaterThanOrEqual(24);
    expect(closeRect.height).toBeGreaterThanOrEqual(24);
    expect(closeRect.left).toBeGreaterThanOrEqual(labelRect.right - 1);
    expect(closeRect.right).toBeLessThanOrEqual(headerRect.right + 1);
  }
}

export const PhoneLegibleLabels: Story = {
  args: {
    fixture: phoneOverviewFixture,
    start: 'main-active',
    config: { phoneLayout: true },
  },
  render: ({ fixture, start, config }) => (
    <FixtureProvider fixture={fixture} start={start} config={config} width={390} height={844}>
      <TmuxyApp />
    </FixtureProvider>
  ),
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 844 },
      description: {
        story:
          'On a 390px phone, the terminal shrinks its font to fit 80 columns, but Tab Overview card captions keep a readable mobile font size and close button tap target, with long tab names truncating cleanly inside their card.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(
      () => {
        expect(ctx().phoneLayout).toBe(true);
        expect(ctx().targetCols).toBe(80);
        expect(canvasElement.querySelector('.pane-layout-item')).not.toBeNull();
      },
      { timeout: 8000 },
    );
    await phoneGridSettled(canvasElement);

    const ptyFont = parseFloat(
      getComputedStyle(canvasElement.querySelector('.phone-pty')!).getPropertyValue(
        '--tmuxy-font-size',
      ),
    );
    expect(ptyFont).toBeLessThan(10);

    const user = userEvent.setup({ delay: 5 });
    const toggle = canvasElement.querySelector<HTMLElement>('[data-testid="tab-overview-toggle"]')!;
    await user.click(toggle);
    const overview = (await waitForOverview(true)) as HTMLElement;
    const grid = overview.querySelector<HTMLElement>('.tab-overview-grid')!;
    const gridRect = box(grid);

    await waitFor(() => expect(firstRowCount(grid)).toBe(2));
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);

    const allSlots = cards(grid);
    expect(allSlots.length).toBeGreaterThanOrEqual(3);
    for (const slot of allSlots) assertPhoneSlotHeader(slot, gridRect);

    const longLabel = allSlots[1].querySelector<HTMLElement>('.tab-overview-slot-label')!;
    expect(getComputedStyle(longLabel).textOverflow).toBe('ellipsis');
    expect(longLabel.scrollWidth).toBeGreaterThan(longLabel.clientWidth);

    await user.keyboard('{Escape}');
    await waitForOverview(false);
  },
};
