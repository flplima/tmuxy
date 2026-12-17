/**
 * The app shell on every theme face (each built-in theme, dark and light) over one
 * recording of real tmux: a tab `main` split side by side, the new pane having
 * printed a 256-colour cell. Each story checks the face's tokens arrive where
 * the design paints them; the probe's axe pass reads the same page for
 * contrast. What the values must be is `infra/__tests__/themeFaces.test.ts`.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { FixtureApp } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import themeFaceSplit from './fixtures/gen/theme-face-split.json';
import uiCheckGroup from './fixtures/gen/ui-check-group.json';
import uiCheckGroupThree from './fixtures/gen/ui-check-group-three.json';
import { channels } from './colorChannels';
import { storyApp } from './storyApp';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Theme Faces',
  component: FixtureApp,
  args: { fixture: asFixture(themeFaceSplit), start: 'split' },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The app shell — tab strip, a split, the status line — on each theme face, painted from that face’s tokens.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

type Theme =
  | 'catppuccin'
  | 'charmmy'
  | 'default'
  | 'dracula'
  | 'fallout'
  | 'gruvbox'
  | 'lisa'
  | 'nord'
  | 'solarized'
  | 'tokyonight';
type Mode = 'dark' | 'light';

/**
 * Read off the root rather than a probe element: `waitFor` re-runs on every
 * DOM mutation, and adding a probe inside it would re-trigger it forever.
 */
function token(name: string): number[] {
  return channels(getComputedStyle(document.documentElement).getPropertyValue(name));
}

function paint(el: Element, property: 'color' | 'outlineColor' | 'backgroundColor'): number[] {
  return channels(getComputedStyle(el)[property]);
}

function face(theme: Theme, mode: Mode): Story {
  return {
    parameters: { docs: { story: { inline: false, iframeHeight: 600 } } },
    play: async ({ canvasElement }) => {
      await waitFor(
        () => expect(canvasElement.querySelectorAll('.pane-layout-item').length).toBe(2),
        { timeout: 8000 },
      );

      // The old face's sheet stays in force until the new one loads, in a link
      // of its own that takes the `tmuxy-theme` id only once it has
      // (themeManager): that id on the new href says the face is in.
      storyApp().send({ type: 'SET_THEME', name: theme });
      storyApp().send({ type: 'SET_THEME_MODE', mode });
      await waitFor(
        () =>
          expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
            `/themes/${theme}.css`,
          ),
        { timeout: 8000 },
      );
      const link = document.getElementById('tmuxy-theme') as HTMLLinkElement;
      const html = document.documentElement;
      expect(link.getAttribute('href')).toBe(`/themes/${theme}.css`);
      expect(html.classList.contains(`theme-${mode}`)).toBe(true);

      const tab = canvasElement.querySelector('.tab-name-active') as HTMLElement;
      const activePane = canvasElement.querySelector(
        '.pane-layout-item.pane-active',
      ) as HTMLElement;
      const status = canvasElement.querySelector('.tmux-status-bar') as HTMLElement;
      const inactivePane = canvasElement.querySelector(
        '.pane-layout-item:not(.pane-active)',
      ) as HTMLElement;
      const header = (pane: HTMLElement) => pane.querySelector('.pane-header') as HTMLElement;
      const title = (pane: HTMLElement) => pane.querySelector('.pane-tab-title') as HTMLElement;
      // The header's tokens are derived (`color-mix`, relative colours), so
      // each is painted on a probe of its own, made once here: a probe made
      // or changed inside `waitFor` would re-trigger it.
      const probes = new Map(
        [
          '--pane-header-bg-active',
          '--pane-header-accent',
          '--pane-header-bg',
          '--pane-header-text-inactive',
        ].map((token) => {
          const probe = document.createElement('span');
          probe.hidden = true;
          probe.style.color = `var(${token})`;
          canvasElement.appendChild(probe);
          return [token, probe] as const;
        }),
      );
      const tokenPaint = (token: string) => paint(probes.get(token)!, 'color');
      // The old face stays applied for a beat after the new sheet loads, and
      // the chrome's colours transition into the new face's.
      await waitFor(
        () => {
          // The pane header: the active one on the accent's dark ground, its
          // title the lifted accent; the other on the pane's dark ground, its
          // title the quiet gray.
          expect(paint(header(activePane), 'backgroundColor')).toEqual(
            tokenPaint('--pane-header-bg-active'),
          );
          expect(paint(title(activePane), 'color')).toEqual(tokenPaint('--pane-header-accent'));
          expect(paint(header(inactivePane), 'backgroundColor')).toEqual(
            tokenPaint('--pane-header-bg'),
          );
          expect(paint(title(inactivePane), 'color')).toEqual(
            tokenPaint('--pane-header-text-inactive'),
          );
          expect(paint(tab, 'color')).toEqual(token('--tab-text-active'));
          expect(paint(activePane, 'outlineColor')).toEqual(token('--pane-focus-border'));
          expect(paint(status, 'backgroundColor')).toEqual(token('--tmux-status-bg'));
          expect(paint(activePane, 'backgroundColor')).toEqual(token('--term-background'));
        },
        { timeout: 5000, interval: 100 },
      );
      probes.forEach((probe) => probe.remove());

      // A 256-colour cell (196, pure red) draws --term-extended-colors of its own
      // colour and the rest its lightness (21%) between the pane's foreground
      // and background: red on most faces, a blend of the two on a monochrome one.
      const cell = [...activePane.querySelectorAll('span')].find(
        (span) => span.textContent === 'RED196',
      );
      if (!cell) throw new Error('the active pane drew no RED196 cell');
      expect(cell.getBoundingClientRect().width).toBeGreaterThan(0);
      const share =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--term-extended-colors'),
        ) / 100;
      const fg = token('--term-foreground');
      const bg = token('--term-background');
      const expected = [255, 0, 0].map(
        (c, i) => c * share + (bg[i] + (fg[i] - bg[i]) * 0.21) * (1 - share),
      );
      const painted = paint(cell, 'color');
      painted.forEach((c, i) => expect(Math.abs(c - expected[i])).toBeLessThanOrEqual(1));

      // Nothing still fading in: the probe's contrast pass reads what is
      // painted when the story ends. Transitions only: the cursor's blink never
      // ends.
      await waitFor(
        () =>
          expect(
            document
              .getAnimations()
              .filter((a) => a instanceof CSSTransition && a.playState === 'running'),
          ).toEqual([]),
        { timeout: 5000, interval: 100 },
      );
    },
  };
}

export const CatppuccinDark = face('catppuccin', 'dark');
export const CatppuccinLight = face('catppuccin', 'light');
export const CharmmyDark = face('charmmy', 'dark');
export const CharmmyLight = face('charmmy', 'light');
export const DefaultDark = face('default', 'dark');
export const DefaultLight = face('default', 'light');
export const DraculaDark = face('dracula', 'dark');
export const DraculaLight = face('dracula', 'light');
export const FalloutDark = face('fallout', 'dark');
export const FalloutLight = face('fallout', 'light');
export const GruvboxDark = face('gruvbox', 'dark');
export const GruvboxLight = face('gruvbox', 'light');
export const LisaDark = face('lisa', 'dark');
export const LisaLight = face('lisa', 'light');
export const NordDark = face('nord', 'dark');
export const NordLight = face('nord', 'light');
export const SolarizedDark = face('solarized', 'dark');
export const SolarizedLight = face('solarized', 'light');
export const TokyonightDark = face('tokyonight', 'dark');
export const TokyonightLight = face('tokyonight', 'light');

/**
 * Lisa's pinstripes in a group's header, in the pane with the keyboard: only
 * the member shown is striped, the parked one is plain paper, as an inactive
 * header is. The active header's pattern used to cover the whole strip, the
 * parked members too, while the member shown sat on plain paper over it.
 */
function lisaGroupStripes(mode: Mode): Story {
  return {
    args: { fixture: asFixture(uiCheckGroup), start: 'grouped' },
    parameters: { docs: { story: { inline: false, iframeHeight: 600 } } },
    play: async ({ canvasElement }) => {
      await waitFor(
        () => expect(canvasElement.querySelector('.pane-tabs-group > .pane-tab')).not.toBeNull(),
        { timeout: 8000 },
      );
      storyApp().send({ type: 'SET_THEME', name: 'lisa' });
      storyApp().send({ type: 'SET_THEME_MODE', mode });
      await waitFor(
        () =>
          expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
            '/themes/lisa.css',
          ),
        { timeout: 8000 },
      );
      const striped = (el: Element) =>
        getComputedStyle(el).backgroundImage.includes('repeating-linear-gradient');
      await waitFor(
        () => {
          const header = canvasElement.querySelector(
            '.pane-header-active:has(> .pane-tabs-group)',
          ) as HTMLElement;
          expect(header).not.toBeNull();
          const shown = header.querySelector('.pane-tabs-group > .pane-tab-selected')!;
          const parked = header.querySelector(
            '.pane-tabs-group > .pane-tab:not(.pane-tab-selected)',
          )!;
          expect(parked.getBoundingClientRect().width).toBeGreaterThan(0);
          expect({
            strip: striped(header),
            shown: striped(shown),
            parked: striped(parked),
          }).toEqual({ strip: false, shown: true, parked: false });
          // Paper under both, the title in ink on the shown member.
          const paper = token('--term-background');
          expect(paint(header, 'backgroundColor')).toEqual(paper);
          expect(paint(shown, 'backgroundColor')).toEqual(paper);
          expect(paint(shown.querySelector('.pane-tab-title')!, 'color')).toEqual(
            token('--term-foreground'),
          );
        },
        { timeout: 5000, interval: 100 },
      );
    },
  };
}

export const LisaGroupStripesLight = lisaGroupStripes('light');
export const LisaGroupStripesDark = lisaGroupStripes('dark');

/** A PNG of a region of the page, read back as pixels: the story probe lends the shot. */
async function shot(rect: { x: number; y: number; width: number; height: number }) {
  const shoot = window.__probeScreenshot;
  if (!shoot) return null;
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  const png = Uint8Array.from(atob(await shoot(rect)), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

/**
 * The pixels within `depth` of a box's edges (top, left, bottom, right) that
 * are the colour given, give or take what the eye cannot tell apart. A corner
 * counts for the top or bottom alone, so a line along the bottom is not read
 * as a side.
 */
async function edgePixelsOf(el: Element, colour: number[], depth = 3) {
  const r = el.getBoundingClientRect();
  const box = {
    x: Math.round(r.left),
    y: Math.round(r.top),
    width: Math.round(r.right) - Math.round(r.left),
    height: Math.round(r.bottom) - Math.round(r.top),
  };
  const image = await shot(box);
  if (!image) return null;
  const found = { top: 0, left: 0, bottom: 0, right: 0 };
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      const near = [0, 1, 2].every((c) => Math.abs(image.data[i + c] - colour[c]) <= 24);
      if (!near) continue;
      if (y < depth) found.top++;
      if (y >= image.height - depth) found.bottom++;
      if (y < depth || y >= image.height - depth) continue;
      if (x < depth) found.left++;
      if (x >= image.width - depth) found.right++;
    }
  }
  return found;
}

/**
 * How far over a pane's or a tab's top its top line is painted, in px, or
 * null without the probe's shots. Read at the middle, clear of the corners.
 */
async function lineAbove(el: Element, colour: string) {
  const r = el.getBoundingClientRect();
  const box = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top) - 3, width: 1 };
  const image = await shot({ ...box, height: 8 });
  if (!image) return null;
  const want = channels(colour);
  const row = Array.from({ length: image.height }, (_, y) => y).find((y) =>
    want.every((v, c) => Math.abs(image.data[y * image.width * 4 + c] - v) <= 8),
  );
  return row === undefined ? 'no line' : 3 - row;
}

/**
 * A group of three in the pane with the keyboard, beside a plain pane: the
 * member shown is boxed in the pane's edge (the focus colour), the pane keeps
 * its outline, and the line under the header, between the tabs and the
 * pane's text, is that edge under every member. No other part of it lies on
 * a parked member's tab: its top, and its side at the end of the strip, are
 * the quiet edge, level with the plain pane's top. The pane's outline used to
 * run up the side of a parked member at the end of the strip.
 */
function groupParkedEdge(theme: Theme, mode: Mode): Story {
  return {
    args: { fixture: asFixture(uiCheckGroupThree), start: 'grouped' },
    parameters: { docs: { story: { inline: false, iframeHeight: 600 } } },
    play: async ({ canvasElement }) => {
      await waitFor(
        () =>
          expect(
            canvasElement.querySelectorAll('.pane-header-active .pane-tabs-group > .pane-tab'),
          ).toHaveLength(3),
        { timeout: 8000 },
      );
      storyApp().send({ type: 'SET_THEME', name: theme });
      storyApp().send({ type: 'SET_THEME_MODE', mode });
      await waitFor(
        () =>
          expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
            `/themes/${theme}.css`,
          ),
        { timeout: 8000 },
      );
      const probe = document.createElement('span');
      probe.hidden = true;
      probe.style.color = 'var(--pane-focus-border)';
      canvasElement.appendChild(probe);
      const header = canvasElement.querySelector(
        '.pane-header-active:has(> .pane-tabs-group)',
      ) as HTMLElement;
      const card = header.closest('.pane-layout-item') as HTMLElement;
      const shown = header.querySelector('.pane-tabs-group > .pane-tab-selected')!;
      const parked = [...header.querySelectorAll('.pane-tabs-group > .pane-tab')].filter(
        (tab) => tab !== shown,
      );
      // The member shown first, so a parked member ends the strip, against
      // the pane's own edge.
      expect(header.querySelector('.pane-tabs-group > .pane-tab:first-child')).toBe(shown);
      expect(parked).toHaveLength(2);
      // The theme in, and nothing still fading toward it.
      await waitFor(
        () => {
          expect(channels(getComputedStyle(header).backgroundColor)).not.toEqual([]);
          expect(
            document
              .getAnimations()
              .filter((a) => a instanceof CSSTransition && a.playState === 'running'),
          ).toEqual([]);
        },
        { timeout: 5000, interval: 100 },
      );
      const focus = paint(probe, 'color');
      probe.remove();
      const isFocus = (colour: string) => {
        const c = channels(colour);
        return c.length === 3 && c.every((v, i) => Math.abs(v - focus[i]) <= 1);
      };

      // The pane keeps its edge, and the member shown is boxed in it.
      const edge = getComputedStyle(card, '::before');
      expect(edge.outlineStyle).toBe('solid');
      if (parseFloat(edge.outlineWidth) > 0) {
        expect(isFocus(edge.outlineColor)).toBe(true);
        // Its top line is level with the plain pane's beside it.
        const plain = canvasElement.querySelector(
          '.pane-layout-item:not(:has(.pane-tabs-group))',
        ) as HTMLElement;
        const above = await lineAbove(plain, getComputedStyle(plain).outlineColor);
        expect(await lineAbove(shown, edge.outlineColor)).toBe(above);
        // A parked member's top is the quiet edge, on the same row.
        const quiet = getComputedStyle(plain).outlineColor;
        for (const tab of parked) expect(await lineAbove(tab, quiet)).toBe(above);
      }
      expect(isFocus(getComputedStyle(shown, '::before').borderTopColor)).toBe(true);
      // The line under the header, which runs under the parked members too,
      // is the pane's focus colour.
      expect(isFocus(getComputedStyle(header, '::after').borderBottomColor)).toBe(true);
      // Nothing a parked tab draws of its own is in the focus colour: its
      // lines are the quiet edge.
      for (const tab of parked) {
        const style = getComputedStyle(tab);
        for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
          if (parseFloat(style[`border${side}Width`]) > 0) {
            expect(isFocus(style[`border${side}Color`])).toBe(false);
          }
        }
        expect(style.boxShadow).toBe('none');
        expect(style.outlineStyle).toBe('none');
        const line = getComputedStyle(tab, '::before');
        expect(line.borderTopStyle).toBe('solid');
        expect(isFocus(line.borderTopColor)).toBe(false);
        expect(getComputedStyle(tab, '::after').content).toBe('none');
      }

      // What is drawn there, where the story probe lends a screenshot: the
      // focus colour on the edges of the member shown, and on a parked
      // member's bottom (the line under the header) alone.
      const shownEdges = await edgePixelsOf(shown, focus);
      if (!shownEdges) return;
      expect(shownEdges.top).toBeGreaterThan(0);
      expect(shownEdges.bottom).toBeGreaterThan(0);
      // The box ends where the member does: none of its ground shows past it.
      expect((await edgePixelsOf(shown, focus, 1))!.right).toBeGreaterThan(0);
      for (const tab of parked) {
        const { bottom, ...rest } = (await edgePixelsOf(tab, focus))!;
        expect({ tab: tab.getAttribute('data-pane-tab'), bottom: bottom > 0, ...rest }).toEqual({
          tab: tab.getAttribute('data-pane-tab'),
          bottom: true,
          top: 0,
          left: 0,
          right: 0,
        });
      }
    },
  };
}

export const GroupParkedEdgeDefaultDark = groupParkedEdge('default', 'dark');
export const GroupParkedEdgeGruvboxDark = groupParkedEdge('gruvbox', 'dark');
export const GroupParkedEdgeCharmmyLight = groupParkedEdge('charmmy', 'light');
