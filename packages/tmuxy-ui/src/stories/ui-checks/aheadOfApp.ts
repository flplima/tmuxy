/**
 * The known differences between the mock and the app, where the mock is ahead
 * of the app on purpose (`aheadLook.css`): the pane header's proposed look.
 * The static checks (`drawnCompare.ts`, `textCompare.ts`) hold a listed
 * element's property to both values here, exactly: the app still draws today's
 * value and the mock the proposed one. The day the app takes the look, its
 * check fails and says to delete the entry; with no entry left the checks hold
 * the app to the mock, the pixels too (`pixelCompare.ts` masks the header
 * strips only while an entry is here). Everything not listed is compared as
 * strictly as ever.
 *
 * Each entry names the element, the pane's state, the property, the rule that
 * sets it on each side, and the computed value on each theme a static story
 * draws, where the two differ. A theme left out draws the two alike and is
 * compared as anything else is. The header's line keeps its width (1px on
 * every face the checks draw, the pane's outline being 1px or 0), so it has no
 * entry and its height is compared like any box. No static story draws a
 * float, so its header has no entry either, nor a stack, so the folded rows'
 * look (narrower and fainter cards) has none.
 */

import type { Mismatch } from './drawnCompare';
import type { Theme } from './uiCheckSteps';

export type AheadElement = 'pane header' | 'header title' | 'header glyph' | 'close button';
export type PaneState = 'active' | 'inactive';

export interface AheadEntry {
  element: AheadElement;
  state: PaneState;
  property: 'backgroundColor' | 'color';
  /** The rule that sets it in the app today, and in the mock. */
  app: string;
  mock: string;
  /** The computed values, app and mock, on each face where they differ. */
  values: Partial<Record<Theme, { app: string; mock: string }>>;
}

export const AHEAD_OF_APP: AheadEntry[] = [
  {
    element: 'pane header',
    state: 'active',
    property: 'backgroundColor',
    app: 'var(--pane-header-bg-active)',
    mock: 'var(--uim-head-on-bg): 20% of --theme-accent over black',
    values: {
      default: { app: 'rgb(0, 33, 0)', mock: 'oklab(0.147003 -0.0396744 0.0304551)' },
      gruvbox: { app: 'rgb(68, 58, 39)', mock: 'oklab(0.145025 0.00608984 0.02792)' },
      dracula: { app: 'rgb(46, 75, 65)', mock: 'oklab(0.174198 -0.0372332 0.0232507)' },
      charmmy: { app: 'rgb(184, 31, 102)', mock: 'oklab(0.104074 0.0384761 -0.000505394)' },
      lisa: { app: 'rgb(255, 255, 255)', mock: 'oklab(0 0 0)' },
    },
  },
  {
    element: 'pane header',
    state: 'inactive',
    property: 'backgroundColor',
    app: 'var(--pane-header-bg)',
    mock: 'var(--uim-head-bg): --term-background 55% toward black (88% on a light face)',
    values: {
      default: { app: 'rgb(27, 27, 27)', mock: 'oklab(0 0 0)' },
      gruvbox: { app: 'rgb(49, 47, 46)', mock: 'oklab(0.152266 0.00000693761 0.00000304878)' },
      dracula: { app: 'rgb(53, 55, 70)', mock: 'oklab(0.158524 0.00159567 -0.0120491)' },
      charmmy: { app: 'rgb(230, 198, 242)', mock: 'oklab(0.870996 0.00550217 -0.00192919)' },
      lisa: { app: 'rgb(255, 255, 255)', mock: 'oklab(0.879995 0.0000400996 0.0000176764)' },
    },
  },
  {
    element: 'header title',
    state: 'active',
    property: 'color',
    app: 'var(--pane-header-accent)',
    mock: 'var(--uim-head-on-text): --theme-accent, its lightness at least 0.7 in oklch',
    values: {
      default: { app: 'rgb(255, 255, 255)', mock: 'oklch(0.735016 0.250078 142.489)' },
      dracula: { app: 'rgb(248, 248, 242)', mock: 'oklch(0.870989 0.219483 148.017)' },
      charmmy: { app: 'rgb(255, 255, 255)', mock: 'oklch(0.7 0.192397 359.247)' },
      lisa: { app: 'rgb(0, 0, 0)', mock: 'oklch(0.7 0 0)' },
    },
  },
  {
    element: 'header title',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text): --text-muted, its oklch lightness at least 0.62 (at most 0.33 on a light face)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklch(0.705753 0.0000350409 23.7745)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklch(0.690257 0.0346493 76.2611)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklch(0.710886 0.0230648 285.885)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklch(0.33 0.0827078 312.163)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklch(0.33 0.0000233139 23.665)' },
    },
  },
  {
    element: 'header glyph',
    state: 'active',
    property: 'color',
    app: 'var(--pane-header-accent)',
    mock: 'var(--uim-head-on-text): --theme-accent, its lightness at least 0.7 in oklch',
    values: {
      default: { app: 'rgb(255, 255, 255)', mock: 'oklch(0.735016 0.250078 142.489)' },
      dracula: { app: 'rgb(248, 248, 242)', mock: 'oklch(0.870989 0.219483 148.017)' },
      charmmy: { app: 'rgb(255, 255, 255)', mock: 'oklch(0.7 0.192397 359.247)' },
      lisa: { app: 'rgb(0, 0, 0)', mock: 'oklch(0.7 0 0)' },
    },
  },
  {
    element: 'header glyph',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklch(0.705753 0.0000350409 23.7745)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklch(0.690257 0.0346493 76.2611)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklch(0.710886 0.0230648 285.885)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklch(0.33 0.0827078 312.163)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklch(0.33 0.0000233139 23.665)' },
    },
  },
  {
    element: 'close button',
    state: 'active',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-on-text): --theme-accent, its lightness at least 0.7 in oklch',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklch(0.735016 0.250078 142.489)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklch(0.725126 0.142882 77.6955)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklch(0.870989 0.219483 148.017)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklch(0.7 0.192397 359.247)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklch(0.7 0 0)' },
    },
  },
  {
    element: 'close button',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklch(0.705753 0.0000350409 23.7745)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklch(0.690257 0.0346493 76.2611)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklch(0.710886 0.0230648 285.885)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklch(0.33 0.0827078 312.163)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklch(0.33 0.0000233139 23.665)' },
    },
  },
];

/** The face in force: the theme sheet the app put on. */
function face(): Theme | null {
  const href = document.getElementById('tmuxy-theme')?.getAttribute('href') ?? '';
  const name = /\/themes\/([a-z]+)\.css$/.exec(href)?.[1];
  return (name as Theme | undefined) ?? null;
}

/**
 * A listed element's property, held to both of its values on the face in
 * force; null when it is not listed there, and the caller compares the two
 * sides as it always does.
 */
export function compareAhead(
  what: string,
  element: AheadElement,
  state: PaneState,
  property: AheadEntry['property'],
  app: string,
  mock: string,
): Mismatch[] | null {
  const current = face();
  const entry = AHEAD_OF_APP.find(
    (e) => e.element === element && e.state === state && e.property === property,
  );
  const listed = current && entry?.values[current];
  if (!listed) return null;
  const where = `${what} ${property} (${state} ${element}, ahead of the app in aheadOfApp.ts on ${current})`;
  const out: Mismatch[] = [];
  if (app !== listed.app) {
    out.push({
      what: `${where}: the app no longer draws today's value; if it has taken the mock's look, delete the entry`,
      app: `${app} (listed ${listed.app})`,
      mock: mock,
    });
  }
  if (mock !== listed.mock) {
    out.push({
      what: `${where}: the mock does not draw the listed value`,
      app: app,
      mock: `${mock} (listed ${listed.mock})`,
    });
  }
  return out;
}

/** Whether any entry is left: while one is, the pixel check masks the header strips. */
export const headersAhead = (): boolean => AHEAD_OF_APP.length > 0;
