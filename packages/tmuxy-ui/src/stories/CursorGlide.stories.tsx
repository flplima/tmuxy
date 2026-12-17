/**
 * The cursor's glide from pane to pane, over panes recorded from real tmux. On,
 * it is painted between the cell it leaves and the one it goes to; with
 * `@tmuxy-smooth-cursor off` (View > Smooth Cursor) or `@tmuxy-animations off`
 * every painted frame has it whole in one cell or the other. The path is read
 * off the polygon the overlay paints, once a frame.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within, userEvent } from 'storybook/test';
import { FixtureApp } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import threePanes from './fixtures/gen/content-three-panes.json';
import { APPEARANCE } from './animationStoryHelpers';
import { cursorPolygon } from './cursorShape';
import { storyApp } from './storyApp';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Cursor Glide',
  component: FixtureApp,
  args: {
    fixture: asFixture(threePanes),
    start: 'at-0',
    transitions: [0, 1, 2].map((n) => ({
      match: new RegExp(`^select-pane -t %${n}$`),
      to: `at-${n}`,
    })),
  },
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** The painted block's left and right edges, or null while none is painted. */
function paintedEdges(root: HTMLElement): [number, number] | null {
  const shape = root.querySelector<HTMLElement>('.smooth-cursor-shape');
  if (!shape || shape.closest<HTMLElement>('.smooth-cursor')?.style.opacity !== '1') return null;
  const xs = cursorPolygon(shape.style.clipPath).map(([x]) => x);
  return xs.length === 4 ? [Math.min(...xs), Math.max(...xs)] : null;
}

function isOn(edges: [number, number] | null, cell: DOMRect): boolean {
  return (
    edges !== null && Math.abs(edges[0] - cell.left) < 1 && Math.abs(edges[1] - cell.right) < 1
  );
}

/** The cell the cursor rests in, once it is painted there in pane `id`. */
async function restsIn(root: HTMLElement, id: string): Promise<DOMRect> {
  return waitFor(
    () => {
      const cell = root.querySelector(`[data-pane-id="${id}"] .terminal-cursor`);
      if (!cell) throw new Error(`no cursor in ${id}`);
      const box = cell.getBoundingClientRect();
      expect(isOn(paintedEdges(root), box)).toBe(true);
      return box;
    },
    { timeout: 8000 },
  );
}

/**
 * Clicks pane `to` and watches the cursor go there from pane `from`: how many
 * painted frames had it anywhere but whole in one of the two cells.
 */
async function framesOnTheWay(root: HTMLElement, from: string, to: string): Promise<number> {
  const start = await restsIn(root, from);
  const painted: Array<[number, number]> = [];
  let watching = true;
  const watch = (async () => {
    while (watching) {
      await nextFrame();
      const edges = paintedEdges(root);
      if (edges) painted.push(edges);
    }
  })();
  await userEvent.click(root.querySelector(`[data-pane-id="${to}"] .terminal-content`)!);
  const end = await restsIn(root, to);
  watching = false;
  await watch;
  return painted.filter((edges) => !isOn(edges, start) && !isOn(edges, end)).length;
}

const pushAppearance = (change: { smoothCursor?: boolean; animations?: boolean }) =>
  storyApp().send({
    type: 'THEME_SETTINGS_RECEIVED',
    theme: 'default',
    mode: 'dark',
    appearance: { ...APPEARANCE, ...change },
  });

async function smoothCursorItem(root: HTMLElement): Promise<HTMLElement> {
  const page = within(document.body);
  await userEvent.click(root.querySelector('.app-menu-button')!);
  await userEvent.click(await page.findByRole('menuitem', { name: 'View' }));
  return page.findByRole('menuitemcheckbox', { name: 'Smooth Cursor' });
}

export const JumpsWhenTurnedOff: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 600 },
      description: {
        story:
          'A click on another pane sends the cursor there. By default frames catch it on the way. View > Smooth Cursor turns that off: the next jump has no frame between the two panes. Turned on again, it glides.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    expect(await framesOnTheWay(canvasElement, '%0', '%1')).toBeGreaterThan(0);

    const item = await smoothCursorItem(canvasElement);
    expect(item).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(item);
    expect(await framesOnTheWay(canvasElement, '%1', '%0')).toBe(0);

    const off = await smoothCursorItem(canvasElement);
    expect(off).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(off);
    expect(await framesOnTheWay(canvasElement, '%0', '%1')).toBeGreaterThan(0);
  },
};

export const JumpsFromTheConfig: Story = {
  parameters: {
    docs: {
      story: { inline: false, iframeHeight: 600 },
      description: {
        story:
          '`@tmuxy-smooth-cursor off` in tmuxy.conf stops the glide, and so does `@tmuxy-animations off` on its own.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    await restsIn(canvasElement, '%0');
    pushAppearance({ smoothCursor: false });
    expect(await framesOnTheWay(canvasElement, '%0', '%1')).toBe(0);

    pushAppearance({ animations: false });
    expect(await framesOnTheWay(canvasElement, '%1', '%0')).toBe(0);

    pushAppearance({});
    expect(await framesOnTheWay(canvasElement, '%0', '%1')).toBeGreaterThan(0);
  },
};
