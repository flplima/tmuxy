/**
 * The phone layout on a tablet held upright (820 × 1180): a coarse pointer
 * of any width gets it. The 80 columns span the wider screen in larger type,
 * and tmux's status line, in 80% of it, has a row as tall as its type: a row
 * of a phone's constant 12px cut the text top and bottom.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureApp, FixtureProvider } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import phoneTwoTabs from './fixtures/gen/phone-two-tabs.json';
import { box, ctx, phoneGridSettled } from './phoneStoryHelpers';
import { PHONE_STATUS_HEIGHT } from '../infra/dom/phoneLayout';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Phone Tablet',
  component: FixtureApp,
  args: {
    fixture: asFixture(phoneTwoTabs),
    start: 'main-active',
    config: { phoneLayout: true },
  },
  render: ({ fixture, start, config }) => (
    <FixtureProvider fixture={fixture} start={start} config={config} width={820} height={1180}>
      <TmuxyApp />
    </FixtureProvider>
  ),
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

export const TabletStatusLine: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 1180 },
      description: {
        story:
          'A tablet upright in the phone layout: the grid spans the screen in larger type, and tmux’s status line under it is as tall as its own type, so its text is whole.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(ctx().targetCols).toBe(80), { timeout: 8000 });
    await phoneGridSettled(canvasElement);
    const status = box(canvasElement.querySelector('.phone-pty .tmux-status-bar'));
    expect(status.height).toBeGreaterThan(PHONE_STATUS_HEIGHT);
    for (const part of ['.statusline-hints', '.statusline-host', '.statusline-session']) {
      const text = box(canvasElement.querySelector(`.phone-pty ${part}`));
      expect(text.height).toBeGreaterThan(0);
      expect(text.top).toBeGreaterThanOrEqual(status.top - 0.5);
      expect(text.bottom).toBeLessThanOrEqual(status.bottom + 0.5);
    }
  },
};
