/**
 * The active pane's outline means "the keyboard is in this pane": it leaves
 * while the tree, the dock or a float holds the keyboard, even though tmux's
 * active pane is unchanged.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { storyApp } from '../stories/storyApp';
import { expect, within, userEvent, waitFor } from 'storybook/test';
import { FixtureApp } from '../stories/FixtureHarness';
import { asFixture } from '../stories/fixtures/FixtureAdapter';
import panes from '../stories/fixtures/gen/panes.json';
import paneFocus from '../stories/fixtures/gen/pane-focus-tree.json';
import panePadding from '../stories/fixtures/gen/pane-padding.json';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Pane Layout',
  component: FixtureApp,
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

const activeOutline = () => {
  const el = document.querySelector<HTMLElement>('.pane-layout-item.pane-active');
  return el ? getComputedStyle(el).outlineColor : null;
};

export const ActivePaneOutlineDefaultAndGruvbox: Story = {
  args: {
    fixture: asFixture(paneFocus),
    start: 'right-active',
    transitions: [
      { match: /^select-pane -t %0$/, to: 'left-active' },
      { match: /^split-window\b.*tmuxy-widget-tree'/, to: 'tree-open' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane %1/i }, { timeout: 8000 });

    storyApp().send({ type: 'SET_THEME', name: 'default' });
    await waitFor(() => expect(activeOutline()).toBe('rgb(0, 123, 0)'), { timeout: 8000 });
    const inactivePane = () =>
      document.querySelector<HTMLElement>('.pane-layout-item.pane-inactive')!;
    expect(getComputedStyle(inactivePane()).outlineColor).not.toBe('rgb(0, 123, 0)');

    // Looked up at click time: the theme change above re-renders the layout,
    // and a node captured before it can be a replaced element.
    const before = storyApp().view().activePaneId;
    await userEvent.click(inactivePane().querySelector('[role="group"]')!);
    await waitFor(() => expect(storyApp().view().activePaneId).not.toBe(before), {
      timeout: 8000,
    });
    await waitFor(() => {
      const active = document.querySelector<HTMLElement>('.pane-layout-item.pane-active')!;
      expect(active.dataset.paneId ?? active.getAttribute('data-pane-id')).not.toBeNull();
      expect(getComputedStyle(active).outlineColor).toBe('rgb(0, 123, 0)');
    });

    // Gruvbox: its yellow accent (#d79921) stepped back toward the pane,
    // rather than a green — the active header's text is the accent itself.
    storyApp().send({ type: 'SET_THEME', name: 'gruvbox' });
    await waitFor(() => expect(activeOutline()).toBe('rgb(145, 108, 36)'), { timeout: 8000 });

    // While the tree holds the keyboard (prefix s) no pane is green.
    const user = userEvent.setup({ delay: 5 });
    await user.keyboard('{Control>}a{/Control}s');
    await waitFor(() => expect(document.querySelector('.sidebar-tree')).not.toBeNull(), {
      timeout: 8000,
    });
    await userEvent.click(document.querySelector('[data-testid="sidebar-content"]') as HTMLElement);
    await waitFor(
      () => expect(document.querySelector('.pane-layout-item.pane-active')).toBeNull(),
      {
        timeout: 8000,
      },
    );
    // `l` hands the keyboard back: the green returns.
    await user.keyboard('l');
    await waitFor(() => expect(activeOutline()).toBe('rgb(145, 108, 36)'), { timeout: 8000 });
  },
};

/**
 * A computed colour as 0–255 channels plus alpha. A `color-mix()` computes to
 * `color(srgb r g b / a)` with 0–1 channels rather than to `rgb()`.
 */
const colorOf = (value: string) => {
  const numbers = (value.match(/[\d.]+/g) ?? []).map(Number);
  const srgb = value.startsWith('color(srgb');
  const rgb = numbers.slice(0, 3).map((c) => (srgb ? c * 255 : c));
  return { rgb, alpha: numbers.length > 3 ? numbers[3] : 1 };
};

const headers = () => {
  const bar = (state: string) => {
    const el = document.querySelector<HTMLElement>(`.pane-layout-item.${state} .pane-header`);
    return el ? colorOf(getComputedStyle(el).backgroundColor) : null;
  };
  const title = document.querySelector<HTMLElement>(
    '.pane-layout-item.pane-active .pane-header .pane-tab-title',
  );
  // The line under each header: drawn inside its row, which keeps its height.
  const line = (state: string) => {
    const el = document.querySelector<HTMLElement>(`.pane-layout-item.${state} .pane-header`);
    if (!el) return null;
    const after = getComputedStyle(el, '::after');
    return {
      ...colorOf(after.backgroundColor),
      height: after.height,
      bottom: after.bottom,
      rowHeight: el.getBoundingClientRect().height,
    };
  };
  return {
    active: bar('pane-active'),
    inactive: bar('pane-inactive'),
    activeLine: line('pane-active'),
    inactiveLine: line('pane-inactive'),
    title: title ? colorOf(getComputedStyle(title).color) : null,
  };
};

/**
 * A pane header's bar is solid, in the theme's own colours: an inactive one a
 * step off the pane, the active one the pane tinted with the accent. Along its
 * bottom runs a 1px line inside the row: the inactive title 30% over the bar,
 * and under the active one the outline's colour. Gruvbox writes the active
 * header's title in its yellow accent.
 */
export const PaneHeaderGrayAndGruvboxAccent: Story = {
  tags: ['nightly'],
  args: { fixture: asFixture(panes), start: 'side-by-side' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane %1/i }, { timeout: 8000 });

    const expectBars = (
      inactive: number[],
      active: number[],
      [inactiveLine, activeLine]: number[][],
    ) => {
      const seen = headers();
      expect(seen.inactive!.rgb).toEqual(inactive);
      expect(seen.active!.rgb).toEqual(active);
      for (const [line, rgb] of [
        [seen.inactiveLine!, inactiveLine],
        [seen.activeLine!, activeLine],
      ] as const) {
        expect(line.rgb).toEqual(rgb);
        expect(line.height).toBe('1px');
        expect(line.bottom).toBe('0px');
        expect(line.rowHeight).toBe(24);
      }
      expect(seen.inactive!.alpha).toBe(1);
      expect(seen.active!.alpha).toBe(1);
      expect(seen.title!.alpha).toBe(1);
      return seen.title!;
    };

    storyApp().send({ type: 'SET_THEME', name: 'default' });
    storyApp().send({ type: 'SET_THEME_MODE', mode: 'dark' });
    await waitFor(
      () =>
        expectBars(
          [0x1b, 0x1b, 0x1b],
          [0x00, 0x21, 0x00],
          [
            [0x3b, 0x3b, 0x3b],
            [0x00, 0x7b, 0x00],
          ],
        ),
      { timeout: 8000 },
    );

    storyApp().send({ type: 'SET_THEME', name: 'gruvbox' });
    await waitFor(
      () => {
        const title = expectBars(
          [0x31, 0x2f, 0x2e],
          [0x44, 0x3a, 0x27],
          [
            [0x54, 0x4e, 0x47],
            [0x91, 0x6c, 0x24],
          ],
        );
        expect(title.rgb).toEqual([215, 153, 33]);
      },
      { timeout: 8000 },
    );

    // Gruvbox, light: the same rule on the cream, and the title a darker
    // yellow, so it reads at 4.5:1 on the tinted bar.
    storyApp().send({ type: 'SET_THEME_MODE', mode: 'light' });
    await waitFor(
      () => {
        const title = expectBars(
          [0xf3, 0xe6, 0xbd],
          [0xe9, 0xd9, 0xaa],
          [
            [0xcc, 0xbf, 0xa0],
            [0xb8, 0x97, 0x59],
          ],
        );
        expect(title.rgb).toEqual([0x82, 0x57, 0x13]);
      },
      { timeout: 8000 },
    );
    storyApp().send({ type: 'SET_THEME_MODE', mode: 'dark' });
  },
};

/** Each pane's card, header and text grid on screen, by tmux id. */
const paneRects = (ids: string[]) =>
  ids.map((id) => {
    const card = document.querySelector<HTMLElement>(`.pane-layout-item[data-pane-id="${id}"]`)!;
    const box = card.getBoundingClientRect();
    const header = card.querySelector('.pane-header')!.getBoundingClientRect();
    const text = card.querySelector('.pane-scroll-container')!.getBoundingClientRect();
    return {
      box,
      text,
      left: text.left - box.left,
      right: box.right - text.right,
      top: text.top - header.bottom,
      bottom: box.bottom - text.bottom,
    };
  });

/**
 * Charmmy pads its panes (`--pane-padding`): the window gives up the cells
 * the row with the most panes needs, and each pane's text sits centred in its
 * card, so the one pane under three gets the spare room, split evenly between
 * its sides. The cards still tile edge to edge, and the text keeps its cells.
 * The default theme has no padding: the text fills its card but for the half
 * cell each side, and the rows start right under the header.
 */
export const CharmmyPanePaddingCentred: Story = {
  args: { fixture: asFixture(panePadding), start: 'three-over-one' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane %3/i }, { timeout: 8000 });
    // Across the top, then the pane below; tmux's widths in cells.
    const ids = ['%0', '%2', '%3', '%1'];
    const cells = [55, 27, 26, 110];

    storyApp().send({ type: 'SET_THEME', name: 'charmmy' });
    await waitFor(
      () => {
        const panes = paneRects(ids);
        const cell = panes[3].text.width / cells[3];
        panes.forEach((p, i) => {
          expect(Math.abs(p.text.width - cells[i] * cell)).toBeLessThan(1);
          expect(Math.abs(p.left - p.right)).toBeLessThanOrEqual(1);
          expect(Math.abs(p.top - p.bottom)).toBeLessThanOrEqual(1);
          expect(p.top).toBeGreaterThanOrEqual(7);
          expect(p.left).toBeGreaterThanOrEqual(8);
        });
        const [a, b, c, below] = panes;
        // The pane alone in its row has the room the row of three spends on
        // its paddings: more each side.
        expect(below.left).toBeGreaterThan(a.left + 8);
        // The cards tile: neighbours meet, and the outer edges line up.
        expect(Math.abs(a.box.right - b.box.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(b.box.right - c.box.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(a.box.left - below.box.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(c.box.right - below.box.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(a.box.bottom - below.box.top)).toBeLessThanOrEqual(1);
      },
      { timeout: 8000 },
    );
    // The marker the pane below printed, on screen inside its card.
    const [printed] = (await canvas.findAllByText(/^ZZ_PAD_D_ZZ$/)).slice(-1);
    const below = paneRects(['%1'])[0].text;
    const at = printed.getBoundingClientRect();
    expect(at.left).toBeGreaterThanOrEqual(below.left);
    expect(at.bottom).toBeLessThanOrEqual(below.bottom);

    storyApp().send({ type: 'SET_THEME', name: 'default' });
    await waitFor(
      () => {
        const panes = paneRects(ids);
        const cell = panes[3].text.width / cells[3];
        for (const p of panes) {
          expect(Math.abs(p.left - cell / 2)).toBeLessThanOrEqual(1);
          expect(Math.abs(p.right - cell / 2)).toBeLessThanOrEqual(1);
          expect(Math.abs(p.top)).toBeLessThanOrEqual(1);
        }
      },
      { timeout: 8000 },
    );
  },
};
