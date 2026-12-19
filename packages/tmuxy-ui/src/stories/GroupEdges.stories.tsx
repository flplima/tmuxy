/**
 * Pane-group edge pixel checks for floats and inset-shadow themes (Lisa,
 * Charmmy). Complements `ThemeFaces.stories.tsx`, keeping both files compact.
 */

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { FixtureApp } from './FixtureHarness';
import { asFixture } from './fixtures/FixtureAdapter';
import floatGroup from './fixtures/gen/float-group.json';
import uiCheckGroupThree from './fixtures/gen/ui-check-group-three.json';
import { channels } from './colorChannels';
import { storyApp } from './storyApp';

const meta: Meta<typeof FixtureApp> = {
  title: 'Mocked App/Group Edges',
  component: FixtureApp,
  args: { fixture: asFixture(floatGroup), start: 'grouped' },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Pane-group edges in a float and on inset-shadow themes: focus box on the shown member, quiet edge on parked members, level with the surrounding frame.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof FixtureApp>;

type Theme = 'charmmy' | 'default' | 'gruvbox' | 'lisa';
type Mode = 'dark' | 'light';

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

function nearColour(data: Uint8ClampedArray, offset: number, want: number[], tol = 24): boolean {
  return [0, 1, 2].every((c) => Math.abs(data[offset + c] - want[c]) <= tol);
}

/** Pixels within `depth` of an element's edges (expanded outward by `pad`). */
async function edgePixelsOf(el: Element, colour: number[], depth = 3, pad = 0) {
  const r = el.getBoundingClientRect();
  const box = {
    x: Math.round(r.left) - pad,
    y: Math.round(r.top) - pad,
    width: Math.round(r.right) - Math.round(r.left) + pad * 2,
    height: Math.round(r.bottom) - Math.round(r.top) + pad * 2,
  };
  const image = await shot(box);
  if (!image) return null;
  const found = { top: 0, left: 0, bottom: 0, right: 0 };
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (!nearColour(image.data, i, colour)) continue;
      if (y < depth) found.top++;
      if (y >= image.height - depth) found.bottom++;
      if (y < depth || y >= image.height - depth) continue;
      if (x < depth) found.left++;
      if (x >= image.width - depth) found.right++;
    }
  }
  return found;
}

/** How many px above `el`'s top edge a solid horizontal line of `colour` starts. */
async function lineAbove(el: Element, colour: number[], tol = 16) {
  const r = el.getBoundingClientRect();
  const width = 12;
  const image = await shot({
    x: Math.round(r.left + r.width / 2 - width / 2),
    y: Math.round(r.top) - 3,
    width,
    height: 8,
  });
  if (!image) return null;
  const row = Array.from({ length: image.height }, (_, y) => y).find((y) =>
    Array.from({ length: image.width }, (_, x) => x).every((x) =>
      nearColour(image.data, (y * image.width + x) * 4, colour, tol),
    ),
  );
  return row === undefined ? 'no line' : 3 - row;
}

/** Whether `colour` appears on the outer right edge of `el` at its vertical centre. */
async function hasRightEdge(el: Element, colour: number[], tol = 16) {
  const r = el.getBoundingClientRect();
  const image = await shot({
    x: Math.round(r.right) - 2,
    y: Math.round(r.top + r.height / 2),
    width: 5,
    height: 1,
  });
  if (!image) return null;
  return Array.from({ length: image.width }, (_, x) => x).some((x) =>
    nearColour(image.data, x * 4, colour, tol),
  );
}

function readVar(canvas: HTMLElement, variable: string): number[] {
  const probe = document.createElement('span');
  probe.hidden = true;
  probe.style.color = `var(${variable})`;
  canvas.appendChild(probe);
  const rgb = channels(getComputedStyle(probe).color);
  probe.remove();
  return rgb;
}

async function applyAndSettle(theme: Theme, mode: Mode) {
  storyApp().send({ type: 'SET_THEME', name: theme });
  storyApp().send({ type: 'SET_THEME_MODE', mode });
  await waitFor(
    () =>
      expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
        `/themes/${theme}.css`,
      ),
    { timeout: 8000 },
  );
  await waitFor(
    () =>
      expect(
        document
          .getAnimations()
          .filter(
            (a) =>
              a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity,
          ),
      ).toEqual([]),
    { timeout: 5000, interval: 100 },
  );
}

function floatGroupStory(theme: Theme, mode: Mode): Story {
  return {
    args: { fixture: asFixture(floatGroup), start: 'grouped' },
    parameters: { docs: { story: { inline: false, iframeHeight: 600 } } },
    play: async ({ canvasElement }) => {
      await waitFor(
        () =>
          expect(
            canvasElement.querySelectorAll(
              '.float-modal .pane-header-active .pane-tabs-group > .pane-tab',
            ),
          ).toHaveLength(3),
        { timeout: 8000 },
      );
      await applyAndSettle(theme, mode);

      const header = canvasElement.querySelector(
        '.float-modal .pane-header-active:has(> .pane-tabs-group)',
      ) as HTMLElement;
      const shown = header.querySelector('.pane-tabs-group > .pane-tab-selected')!;
      const parked = [...header.querySelectorAll('.pane-tabs-group > .pane-tab')].filter(
        (tab) => tab !== shown,
      );
      expect(header.querySelector('.pane-tabs-group > .pane-tab:first-child')).toBe(shown);
      expect(parked).toHaveLength(2);

      const focus = readVar(canvasElement, '--pane-focus-border');
      const quiet = readVar(canvasElement, '--pane-header-border');
      const matches = (colour: string, target: number[]) => {
        const c = channels(colour);
        return c.length === 3 && c.every((v, i) => Math.abs(v - target[i]) <= 1);
      };

      expect(matches(getComputedStyle(shown, '::before').borderTopColor, focus)).toBe(true);
      expect(matches(getComputedStyle(header, '::after').borderBottomColor, focus)).toBe(true);
      for (const tab of parked) {
        const line = getComputedStyle(tab, '::before');
        expect(line.borderTopStyle).toBe('solid');
        expect(matches(line.borderTopColor, quiet)).toBe(true);
      }
      const lastParked = parked[parked.length - 1];
      const lastLine = getComputedStyle(lastParked, '::before');
      expect(lastLine.borderRightStyle).toBe('solid');
      expect(matches(lastLine.borderRightColor, quiet)).toBe(true);

      // Rendered pixel checks under the story probe.
      const shownTop = await lineAbove(shown, focus);
      if (shownTop === null) return;
      expect(shownTop).toBe(1);
      for (const tab of parked) {
        expect(await lineAbove(tab, quiet)).toBe(shownTop);
        const { bottom, ...rest } = (await edgePixelsOf(tab, focus))!;
        expect({ tab: tab.getAttribute('data-pane-tab'), bottom: bottom > 0, ...rest }).toEqual({
          tab: tab.getAttribute('data-pane-tab'),
          bottom: true,
          top: 0,
          left: 0,
          right: 0,
        });
      }
      expect(await hasRightEdge(lastParked, quiet)).toBe(true);
      expect(await hasRightEdge(lastParked, focus)).toBe(false);
    },
  };
}

export const FloatGroupDefaultDark = floatGroupStory('default', 'dark');
export const FloatGroupGruvboxDark = floatGroupStory('gruvbox', 'dark');
export const FloatGroupCharmmyLight = floatGroupStory('charmmy', 'light');

/**
 * Inset-shadow themes (Lisa, Charmmy) draw a 2px card edge at the top of the
 * header (`--pane-outline-width: 0px`). A group's top edge must sit on the
 * exact same row as a plain pane beside it (`lineAbove === 0`), with curved
 * outer corners matching `--pane-radius`, and no focus colour on parked tabs'
 * top or side edges (for non-monochrome faces).
 */
function insetThemeGroupStory(theme: 'lisa' | 'charmmy', mode: Mode): Story {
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
      await applyAndSettle(theme, mode);

      const header = canvasElement.querySelector(
        '.pane-header-active:has(> .pane-tabs-group)',
      ) as HTMLElement;
      const plain = canvasElement.querySelector(
        '.pane-layout-item:not(:has(.pane-tabs-group)) .pane-header',
      ) as HTMLElement;
      const shown = header.querySelector('.pane-tabs-group > .pane-tab-selected')!;
      const parked = [...header.querySelectorAll('.pane-tabs-group > .pane-tab')].filter(
        (tab) => tab !== shown,
      );
      expect(header.querySelector('.pane-tabs-group > .pane-tab:first-child')).toBe(shown);
      expect(parked).toHaveLength(2);

      // Header boxes sit on the same top row as the plain pane beside them.
      expect(Math.round(header.getBoundingClientRect().top)).toBe(
        Math.round(plain.getBoundingClientRect().top),
      );

      const focus = readVar(canvasElement, '--pane-focus-border');
      const quiet = readVar(canvasElement, '--pane-header-border');
      const radius = getComputedStyle(document.documentElement)
        .getPropertyValue('--pane-radius')
        .trim();
      const lastParked = parked[parked.length - 1];
      expect(getComputedStyle(shown, '::before').borderTopLeftRadius).toBe(radius);
      expect(getComputedStyle(lastParked, '::before').borderTopRightRadius).toBe(radius);

      // Rendered pixel checks under the story probe: top edge starts at y = 0
      // of the header (not shifted down 2px by a header cut).
      const shownTop = await lineAbove(shown, focus);
      if (shownTop === null) return;
      expect(shownTop).toBe(0);
      for (const tab of parked) {
        expect(await lineAbove(tab, quiet)).toBe(0);
      }
      if (theme === 'lisa') {
        expect(await lineAbove(plain, quiet)).toBe(0);
        return;
      }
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

export const TiledGroupLisaLight = insetThemeGroupStory('lisa', 'light');
export const TiledGroupLisaDark = insetThemeGroupStory('lisa', 'dark');
export const TiledGroupCharmmyLight = insetThemeGroupStory('charmmy', 'light');
export const TiledGroupCharmmyDark = insetThemeGroupStory('charmmy', 'dark');
