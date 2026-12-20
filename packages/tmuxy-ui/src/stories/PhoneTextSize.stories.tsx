/**
 * Phone text sizing and status line layout at 390 x 844: making text bigger
 * (or terminal text bigger) fits fewer columns and enlarges the terminal
 * glyphs, while keeping the status line's right items (inbox badge and
 * `[tmuxy]`) inside the bar without clipping.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureApp, FixtureProvider } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import phoneTwoTabs from './fixtures/gen/phone-two-tabs.json';
import { box, ctx, phoneGridSettled } from './phoneStoryHelpers';
import { storyApp } from './storyApp';
import type { ActivityRow } from '../domain/activity';
import { pid, wid } from '../test/wire';

const activityRow = (pane: string, state: ActivityRow['state']): ActivityRow => ({
  paneId: pid(pane),
  windowId: wid('@0'),
  session: 'tmuxy',
  tab: 'main',
  tabIndex: 0,
  state,
  name: 'claude',
  said: '',
});

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Phone Text Size',
  component: FixtureApp,
  args: {
    fixture: { ...asFixture(phoneTwoTabs), hostname: 'user@workstation' },
    start: 'main-active',
    config: { phoneLayout: true },
  },
  render: ({ fixture, start, config }) => (
    <FixtureProvider fixture={fixture} start={start} config={config} width={390} height={844}>
      <TmuxyApp />
    </FixtureProvider>
  ),
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

function expectRightItemsInsideBar(root: Element) {
  const bar = box(root.querySelector('.phone-pty .tmux-status-bar'));
  for (const sel of ['.statusline-inbox', '.statusline-session']) {
    const item = box(root.querySelector(`.phone-pty ${sel}`));
    expect(item.width, sel).toBeGreaterThan(0);
    expect(item.left, `${sel} left`).toBeGreaterThanOrEqual(bar.left - 0.5);
    expect(item.right, `${sel} right`).toBeLessThanOrEqual(bar.right + 0.5);
    expect(item.top, `${sel} top`).toBeGreaterThanOrEqual(bar.top - 0.5);
    expect(item.bottom, `${sel} bottom`).toBeLessThanOrEqual(bar.bottom + 0.5);
  }
}

export const BiggerTextAndInboxBadge: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 844 },
      description: {
        story:
          'On a 390px phone with the inbox warning/error badge visible, `[tmuxy]` stays inside the status bar at normal size and after enlarging text via Make Text Bigger and Make Terminal Text Bigger, while the terminal fits fewer columns in larger type.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    try {
      await waitFor(
        () => {
          expect(ctx().phoneLayout).toBe(true);
          expect(ctx().targetCols).toBe(80);
          expect(canvasElement.querySelector('.pane-layout-item')).not.toBeNull();
        },
        { timeout: 8000 },
      );
      await phoneGridSettled(canvasElement);

      storyApp().send({
        type: 'ACTIVITY_LOADED',
        rows: [activityRow('%1', 'needs-input'), activityRow('%2', 'error')],
      });
      await waitFor(() =>
        expect(canvasElement.querySelector('.phone-pty .statusline-inbox')).not.toBeNull(),
      );
      expectRightItemsInsideBar(canvasElement);

      const initialFont = parseFloat(
        getComputedStyle(canvasElement.querySelector('.phone-pty')!).getPropertyValue(
          '--tmuxy-font-size',
        ),
      );
      const initialCellWidth = ctx().charWidth;
      const initialStripHeight = box(
        canvasElement.querySelector('[data-testid="phone-tab-strip"]'),
      ).height;

      // Navigate Menu -> View in the phone bottom sheet.
      const menuTab = canvasElement.querySelector(
        '.phone-tabs [role="tab"][data-view="menu"]',
      ) as HTMLElement;
      await userEvent.click(menuTab);
      const row = (label: string) =>
        [...canvasElement.querySelectorAll<HTMLElement>('.phone-menu-row')].find(
          (el) => el.textContent === label,
        );
      await waitFor(() => expect(row('View')).not.toBeUndefined(), { timeout: 4000 });
      await userEvent.click(row('View')!);
      await waitFor(() => expect(row('Make Text Bigger')).not.toBeUndefined(), { timeout: 4000 });

      for (let i = 0; i < 4; i++) await userEvent.click(row('Make Text Bigger')!);
      await waitFor(() => expect(ctx().targetCols).toBeLessThan(70), { timeout: 4000 });
      const biggerFont = parseFloat(
        getComputedStyle(canvasElement.querySelector('.phone-pty')!).getPropertyValue(
          '--tmuxy-font-size',
        ),
      );
      expect(biggerFont).toBeGreaterThan(initialFont);
      expect(ctx().charWidth).toBeGreaterThan(initialCellWidth);
      expectRightItemsInsideBar(canvasElement);

      // Reset, then grow only terminal text.
      await userEvent.click(row('Make Text Normal Size')!);
      await waitFor(() => expect(ctx().targetCols).toBe(80), { timeout: 4000 });

      for (let i = 0; i < 4; i++) await userEvent.click(row('Make Terminal Text Bigger')!);
      await waitFor(() => expect(ctx().targetCols).toBeLessThan(70), { timeout: 4000 });
      const termBiggerFont = parseFloat(
        getComputedStyle(canvasElement.querySelector('.phone-pty')!).getPropertyValue(
          '--tmuxy-font-size',
        ),
      );
      expect(termBiggerFont).toBeGreaterThan(initialFont);
      expect(
        box(canvasElement.querySelector('[data-testid="phone-tab-strip"]')).height,
      ).toBeCloseTo(initialStripHeight, 0);
      expectRightItemsInsideBar(canvasElement);
    } finally {
      storyApp().send({ type: 'RESET_FONT_SIZE' });
      localStorage.clear();
    }
  },
};
