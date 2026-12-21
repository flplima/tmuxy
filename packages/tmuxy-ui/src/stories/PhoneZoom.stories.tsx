/**
 * The phone's zoom with the keyboard up and down, upright and sideways.
 * Upright, the bar under the keys moves down with the zoom. No headless
 * browser draws a keyboard, so the stories bring up a mock one
 * (keyboardMock.ts): the screen loses its height and a keyboard is drawn there.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { TmuxyApp } from '../lib';
import { FixtureApp, FixtureProvider } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import phoneTwoTabs from './fixtures/gen/phone-two-tabs.json';
import phoneUpright from './fixtures/gen/phone-upright.json';
import { box, ctx, doubleTapTerminal, phoneGridSettled, tapAt } from './phoneStoryHelpers';
import { mockKeyboard } from './keyboardMock';
import { PHONE_STATUS_HEIGHT } from '../infra/dom/phoneLayout';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Phone Zoom',
  component: FixtureApp,
  args: {
    fixture: asFixture(phoneTwoTabs),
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

const KEYBOARD_UPRIGHT = 300;
const KEYBOARD_SIDEWAYS = 170;

const rows = (root: Element) => [
  ...root.querySelectorAll('.phone-pty .pane-active .terminal-line'),
];

async function expectCursorInView(root: Element) {
  await waitFor(
    () => {
      const term = box(root.querySelector('.phone-pty'));
      const cursor = box(root.querySelector('.phone-pty .pane-active .terminal-cursor'));
      expect(cursor.height).toBeGreaterThan(0);
      expect(cursor.top).toBeGreaterThanOrEqual(term.top - 0.5);
      expect(cursor.bottom).toBeLessThanOrEqual(term.bottom + 0.5);
      const keyboard = box(document.querySelector('[data-testid="mock-keyboard"]'));
      expect(cursor.bottom).toBeLessThanOrEqual(keyboard.top + 0.5);
    },
    { timeout: 5000 },
  );
}

export const ZoomShowsEveryRow: Story = {
  args: { fixture: asFixture(phoneUpright) },
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 844 },
      description: {
        story:
          'A double tap zooms the terminal to twice its size, its status line with it, and the bottom sheet gives up its room to match while the key row stays at the bottom; when the doubled picture is taller than the screen, the terminal box scrolls vertically as well as sideways. A keyboard coming up cuts the terminal shorter still and keeps the cursor’s row in view above the keyboard.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(
      () => {
        expect(ctx().phoneLayout).toBe(true);
        expect(canvasElement.querySelector('.phone-pty .terminal-cursor')).not.toBeNull();
      },
      { timeout: 8000 },
    );
    await phoneGridSettled(canvasElement);
    const before = box(canvasElement.querySelector('.phone-pty .pane-container'));
    const barBefore = box(canvasElement.querySelector('[data-testid="phone-divider"]'));
    const lowerBefore = box(canvasElement.querySelector('.phone-lower'));
    const targetRows = ctx().targetRows;
    doubleTapTerminal(canvasElement);

    await waitFor(() => {
      expect(canvasElement.querySelector('.phone-pty.is-zoomed')).not.toBeNull();
      expect(ctx().phoneZoom).toBe(2);
    });
    await waitFor(() => {
      const bar = box(canvasElement.querySelector('[data-testid="phone-divider"]'));
      expect(bar.top).toBeGreaterThanOrEqual(barBefore.top + lowerBefore.height - 1);
      // The status line is part of the picture: twice its size too.
      const line = box(canvasElement.querySelector('.phone-pty .tmux-status-bar'));
      expect(line.height).toBeCloseTo(2 * PHONE_STATUS_HEIGHT, 0);
    });
    const viewport = canvasElement.querySelector('.phone-zoom-viewport') as HTMLElement;
    const term = canvasElement.querySelector('.phone-pty') as HTMLElement;
    await waitFor(() => {
      const lines = rows(canvasElement);
      expect(lines.length).toBeGreaterThanOrEqual(23);
      const first = box(lines[0]);
      const last = box(lines[lines.length - 1]);
      expect(last.height).toBeCloseTo(first.height, 0);
      expect(first.height).toBeGreaterThan(before.height / targetRows + 2);
      expect(first.top).toBeGreaterThanOrEqual(box(viewport).top - 0.5);
      expect(last.bottom).toBeLessThanOrEqual(box(viewport).bottom + 0.5);
    });
    expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth + 10);
    expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight + 1);
    expect(term.scrollHeight).toBeGreaterThan(term.clientHeight + 10);
    expect(box(canvasElement.querySelector('.key-row')).top).toBeGreaterThanOrEqual(
      box(term).bottom - 0.5,
    );
    expect(box(canvasElement.querySelector('.key-row')).bottom).toBeLessThanOrEqual(844.5);

    const putAway = mockKeyboard(canvasElement.querySelector('.app-container')!, KEYBOARD_UPRIGHT);
    try {
      await waitFor(() => expect(term.scrollHeight).toBeGreaterThan(term.clientHeight + 10), {
        timeout: 5000,
      });
      await expectCursorInView(canvasElement);
      expect(box(canvasElement.querySelector('.key-row')).bottom).toBeLessThanOrEqual(
        box(document.querySelector('[data-testid="mock-keyboard"]')).top + 0.5,
      );
    } finally {
      putAway();
    }

    // A double tap again: back to the grid's own size, and the bar with it.
    doubleTapTerminal(canvasElement);
    await waitFor(() => {
      expect(canvasElement.querySelector('.phone-pty.is-zoomed')).toBeNull();
      expect(box(canvasElement.querySelector('[data-testid="phone-divider"]')).top).toBeCloseTo(
        barBefore.top,
        0,
      );
    });
  },
};

export const ZoomSidewaysWithTheKeyboard: Story = {
  render: ({ fixture, start, config }) => (
    <FixtureProvider fixture={fixture} start={start} config={config} width={844} height={390}>
      <TmuxyApp />
    </FixtureProvider>
  ),
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 390 },
      description: {
        story:
          'Held sideways and zoomed, the doubled terminal is taller than the screen, so it scrolls up and down as well as sideways; the tree and the side pane keep their columns beside it and the keys their row. A keyboard coming up cuts it shorter still, and it scrolls to keep the cursor’s row in view.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(
      () => {
        expect(ctx().phoneLandscape).toBe(true);
        expect(canvasElement.querySelector('.phone-pty .terminal-cursor')).not.toBeNull();
      },
      { timeout: 8000 },
    );
    await phoneGridSettled(canvasElement);
    doubleTapTerminal(canvasElement);
    await waitFor(() => expect(canvasElement.querySelector('.phone-pty.is-zoomed')).not.toBeNull());
    const term = canvasElement.querySelector('.phone-pty') as HTMLElement;
    const viewport = canvasElement.querySelector('.phone-zoom-viewport') as HTMLElement;
    await waitFor(() => {
      expect(term.scrollHeight).toBeGreaterThan(term.clientHeight + 10);
      expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth + 10);
    });
    // Sideways the tree and the side pane keep their columns.
    expect(box(canvasElement.querySelector('.phone-side-left .phone-tree')).width).toBeGreaterThan(
      0,
    );
    expect(box(canvasElement.querySelector('.phone-side-right')).width).toBeGreaterThan(0);

    const putAway = mockKeyboard(canvasElement.querySelector('.app-container')!, KEYBOARD_SIDEWAYS);
    try {
      await waitFor(
        () => expect(box(term).height).toBeLessThanOrEqual(390 - KEYBOARD_SIDEWAYS + 0.5),
        {
          timeout: 5000,
        },
      );
      await expectCursorInView(canvasElement);
    } finally {
      putAway();
    }
  },
};

export const DoubleTapZoomsTheTerminal: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 844 },
      description: {
        story:
          'A double tap on the terminal draws it at twice its size in a viewport that scrolls, around the point tapped — the browser’s zoom, not tmux’s: the window keeps its grid and the cell measurement is untouched. A second double tap puts it back.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(
      () => {
        expect(ctx().phoneLayout).toBe(true);
        expect(canvasElement.querySelector('.pane-active [role="log"]')).not.toBeNull();
      },
      { timeout: 8000 },
    );
    const log = canvasElement.querySelector('.pane-active [role="log"]')!;
    const grid = box(canvasElement.querySelector('.phone-pty .pane-container'));
    const viewport = canvasElement.querySelector('.phone-zoom-viewport') as HTMLElement;
    const at = { x: grid.left + grid.width / 2, y: grid.top + grid.height / 2 };

    tapAt(log, at.x, at.y);
    tapAt(log, at.x + 2, at.y + 2);
    await waitFor(() => {
      expect(canvasElement.querySelector('.phone-pty.is-zoomed')).not.toBeNull();
      expect(box(canvasElement.querySelector('.phone-pty .pane-container')).width).toBeCloseTo(
        grid.width * 2,
        0,
      );
      expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth + 10);
      expect(viewport.scrollLeft).toBeGreaterThan(50);
    });
    expect(ctx().targetCols).toBe(80);
    expect(box(viewport).width).toBeCloseTo(grid.width, 0);

    tapAt(log, at.x, at.y);
    tapAt(log, at.x + 2, at.y + 2);
    await waitFor(() => {
      expect(canvasElement.querySelector('.phone-pty.is-zoomed')).toBeNull();
      expect(box(canvasElement.querySelector('.phone-pty .pane-container')).width).toBeCloseTo(
        grid.width,
        0,
      );
      expect(viewport.scrollLeft).toBe(0);
    });
  },
};
