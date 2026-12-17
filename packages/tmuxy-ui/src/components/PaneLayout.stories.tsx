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
import { channels } from '../stories/colorChannels';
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
    // Without the keyboard, a pane's outline and the line under its header are
    // one edge: the same solid colour, as wide.
    await waitFor(() => {
      const edge = getComputedStyle(inactivePane());
      const line = getComputedStyle(inactivePane().querySelector('.pane-header')!, '::after');
      expect(edge.outlineColor).not.toContain('/');
      expect([edge.outlineColor, edge.outlineWidth]).toEqual([
        line.borderBottomColor,
        line.borderBottomWidth,
      ]);
    });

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
    // rather than a green.
    storyApp().send({ type: 'SET_THEME', name: 'gruvbox' });
    await waitFor(() => expect(activeOutline()).toBe('rgb(141, 105, 33)'), { timeout: 8000 });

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
    await waitFor(() => expect(activeOutline()).toBe('rgb(141, 105, 33)'), { timeout: 8000 });
  },
};

/** A painted colour's 0–255 channels and its alpha, whatever form it computes to. */
const colorOf = (value: string) => {
  const alpha = value.match(/\/\s*([\d.]+)\s*\)$/) ?? value.match(/^rgba\([^)]*,\s*([\d.]+)\)$/);
  return { rgb: channels(value), alpha: alpha ? Number(alpha[1]) : 1 };
};

const headers = () => {
  const header = (state: string) =>
    document.querySelector<HTMLElement>(`.pane-layout-item.${state} .pane-header`);
  const bar = (state: string) => {
    const el = header(state);
    return el ? colorOf(getComputedStyle(el).backgroundColor) : null;
  };
  // The line under each header: drawn inside its row, which keeps its height.
  const line = (state: string) => {
    const el = header(state);
    if (!el) return null;
    const after = getComputedStyle(el, '::after');
    return {
      ...colorOf(after.borderBottomColor),
      height: after.borderBottomWidth,
      bottom: after.bottom,
      rowHeight: el.getBoundingClientRect().height,
    };
  };
  const title = (state: string) => {
    const el = header(state)?.querySelector<HTMLElement>('.pane-tab-title');
    return el ? colorOf(getComputedStyle(el).color) : null;
  };
  return {
    active: bar('pane-active'),
    inactive: bar('pane-inactive'),
    activeLine: line('pane-active'),
    inactiveLine: line('pane-inactive'),
    title: title('pane-active'),
    inactiveTitle: title('pane-inactive'),
  };
};

/** The header's tokens, each painted on a probe made once, outside any `waitFor`. */
const HEADER_TOKENS = [
  '--pane-header-bg',
  '--pane-header-bg-active',
  '--pane-header-border',
  '--pane-header-border-active',
  '--pane-header-accent',
  '--pane-header-text-inactive',
] as const;

function tokenProbes(root: HTMLElement) {
  const probes = HEADER_TOKENS.map((token) => {
    const probe = document.createElement('span');
    probe.hidden = true;
    probe.style.color = `var(${token})`;
    root.appendChild(probe);
    return [token, probe] as const;
  });
  return {
    paint: (token: (typeof HEADER_TOKENS)[number]) =>
      channels(getComputedStyle(probes.find(([t]) => t === token)![1]).color),
    remove: () => probes.forEach(([, probe]) => probe.remove()),
  };
}

/**
 * A pane header's bar is solid, from the theme's tokens: an inactive one the
 * pane a step lighter, the active one the accent taken most of the way
 * to black. Along its bottom runs a 1px line inside the row: the quiet title
 * over the bar, and under the active one the outline's colour. The active
 * title is the accent, lifted to read; the inactive one the quiet gray.
 * Gruvbox's yellow accent shows through in its dark face and its light one.
 */
export const PaneHeaderGrayAndGruvboxAccent: Story = {
  tags: ['nightly'],
  args: { fixture: asFixture(panes), start: 'side-by-side' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('group', { name: /Pane %1/i }, { timeout: 8000 });
    const tokens = tokenProbes(canvasElement);

    const expectBars = () => {
      const seen = headers();
      expect(seen.inactive!.rgb).toEqual(tokens.paint('--pane-header-bg'));
      expect(seen.active!.rgb).toEqual(tokens.paint('--pane-header-bg-active'));
      expect(seen.inactiveLine!.rgb).toEqual(tokens.paint('--pane-header-border'));
      expect(seen.activeLine!.rgb).toEqual(tokens.paint('--pane-header-border-active'));
      expect(seen.title!.rgb).toEqual(tokens.paint('--pane-header-accent'));
      expect(seen.inactiveTitle!.rgb).toEqual(tokens.paint('--pane-header-text-inactive'));
      for (const line of [seen.inactiveLine!, seen.activeLine!]) {
        expect(line.height).toBe('1px');
        expect(line.bottom).toBe('0px');
        expect(line.rowHeight).toBe(24);
      }
      for (const solid of [seen.inactive!, seen.active!, seen.title!]) expect(solid.alpha).toBe(1);
      return seen;
    };

    storyApp().send({ type: 'SET_THEME', name: 'default' });
    storyApp().send({ type: 'SET_THEME_MODE', mode: 'dark' });
    await waitFor(
      () => {
        const seen = expectBars();
        // The default dark face: a gray bar over a black pane, the active one a deep green.
        expect(seen.inactive!.rgb).toEqual([29, 29, 29]);
        expect(seen.active!.rgb).toEqual([0, 25, 0]);
      },
      { timeout: 8000 },
    );

    for (const mode of ['dark', 'light'] as const) {
      storyApp().send({ type: 'SET_THEME', name: 'gruvbox' });
      storyApp().send({ type: 'SET_THEME_MODE', mode });
      await waitFor(
        () => {
          expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
            '/themes/gruvbox.css',
          );
          expect(document.documentElement.classList.contains(`theme-${mode}`)).toBe(true);
          const seen = expectBars();
          // The yellow accent shows in the title: red above blue.
          const [r, , b] = seen.title!.rgb;
          expect(r).toBeGreaterThan(b + 60);
        },
        { timeout: 8000 },
      );
    }
    tokens.remove();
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
