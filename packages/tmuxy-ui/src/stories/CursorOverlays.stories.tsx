/**
 * The cursor is one overlay for the whole app (SmoothCursor), so what covers
 * the terminal has to be above that overlay on the z ladder (styles.css), or
 * the active pane's cursor is drawn on top of it: the keys view, the activity
 * list and the dialogs.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { FixtureApp } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import panes from './fixtures/gen/panes.json';
import { storyApp } from './storyApp';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Cursor Overlays',
  component: FixtureApp,
  args: { fixture: asFixture(panes), start: 'one' },
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

/**
 * What is painted on top at the middle of the cursor. The overlay takes no
 * pointer, so the story gives its block one (`hittable`) and
 * `elementFromPoint` answers in paint order. Not toggled per look: `waitFor`
 * runs again on every attribute written.
 */
function onTopOfCursor(root: HTMLElement): 'cursor' | Element | null {
  const anchor = root.querySelector('.pane-active .terminal-cursor');
  const shape = root.querySelector<HTMLElement>('.smooth-cursor-shape');
  if (!anchor || !shape) throw new Error('no cursor yet');
  expect(shape.closest<HTMLElement>('.smooth-cursor')?.style.opacity).toBe('1');
  const r = anchor.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit === shape ? 'cursor' : hit;
}

function hittable(): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = '.smooth-cursor-shape { pointer-events: auto; }';
  return document.head.appendChild(style);
}

/** The cursor is on top of the terminal, and under `selector` once it is open. */
async function covers(root: HTMLElement, selector: string, open: () => unknown) {
  await waitFor(() => expect(onTopOfCursor(root)).toBe('cursor'), { timeout: 8000 });
  await open();
  await waitFor(() => {
    const hit = onTopOfCursor(root);
    expect(hit).not.toBe('cursor');
    expect((hit as Element | null)?.closest(selector)).not.toBeNull();
  });
}

export const CoveredByTheKeysViewTheActivityListAndADialog: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 600 },
      description: {
        story:
          'The keys view, the activity list and the Kill Session dialog each cover the terminal, and its cursor with it: a hit test at the cursor lands on the overlay. Closed again, the cursor is back on top.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const style = hittable();
    const toggleKeys = () => storyApp().send({ type: 'TOGGLE_KEYS_VIEW' });
    await covers(canvasElement, '.keys-view', toggleKeys);
    toggleKeys();

    const toggleActivity = () => storyApp().send({ type: 'TOGGLE_ACTIVITY' });
    await covers(canvasElement, '.activity-inbox', toggleActivity);
    toggleActivity();

    const page = within(document.body);
    await covers(document.body, '.modal-overlay', async () => {
      await userEvent.click(canvasElement.querySelector('.app-menu-button')!);
      await userEvent.click(await page.findByRole('menuitem', { name: 'Session' }));
      await userEvent.click(await page.findByRole('menuitem', { name: /kill session/i }));
      await page.findByText(/kill session .*\?/i);
    });
    await userEvent.click(page.getByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(onTopOfCursor(canvasElement)).toBe('cursor'));
    style.remove();
  },
};
