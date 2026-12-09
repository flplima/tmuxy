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
 * float, so its header has no entry either.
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
    mock: 'var(--uim-head-on-bg): 14% of --pane-focus-border over --uim-head-bg',
    values: {
      default: { app: 'rgb(0, 33, 0)', mock: 'oklab(0.0707082 -0.0190833 0.0146488)' },
      gruvbox: { app: 'rgb(68, 58, 39)', mock: 'oklab(0.208692 0.00232479 0.0136517)' },
      dracula: { app: 'rgb(46, 75, 65)', mock: 'oklab(0.227388 -0.0159985 -0.000472567)' },
      charmmy: { app: 'rgb(184, 31, 102)', mock: 'oklab(0.821908 0.0316651 -0.00201288)' },
      lisa: { app: 'rgb(255, 255, 255)', mock: 'oklab(0.756795 0.0000344857 0.0000152017)' },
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
    mock: 'var(--theme-accent)',
    values: {
      default: { app: 'rgb(255, 255, 255)', mock: 'rgb(0, 205, 0)' },
      dracula: { app: 'rgb(248, 248, 242)', mock: 'rgb(80, 250, 123)' },
      charmmy: { app: 'rgb(255, 255, 255)', mock: 'rgb(184, 31, 102)' },
    },
  },
  {
    element: 'header title',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text): --theme-accent 78% over --uim-head-bg (85% on a light face)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklab(0.573312 -0.15473 0.118775)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklab(0.599097 0.0237519 0.108889)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklab(0.714247 -0.144859 0.0880269)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklab(0.572963 0.164349 -0.0024373)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklab(0.131999 0.00000601494 0.00000265145)' },
    },
  },
  {
    element: 'header glyph',
    state: 'active',
    property: 'color',
    app: 'var(--pane-header-accent)',
    mock: 'var(--theme-accent)',
    values: {
      default: { app: 'rgb(255, 255, 255)', mock: 'rgb(0, 205, 0)' },
      dracula: { app: 'rgb(248, 248, 242)', mock: 'rgb(80, 250, 123)' },
      charmmy: { app: 'rgb(255, 255, 255)', mock: 'rgb(184, 31, 102)' },
    },
  },
  {
    element: 'header glyph',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklab(0.573312 -0.15473 0.118775)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklab(0.599097 0.0237519 0.108889)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklab(0.714247 -0.144859 0.0880269)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklab(0.572963 0.164349 -0.0024373)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklab(0.131999 0.00000601494 0.00000265145)' },
    },
  },
  {
    element: 'close button',
    state: 'active',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--theme-accent)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'rgb(0, 205, 0)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'rgb(215, 153, 33)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'rgb(80, 250, 123)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'rgb(184, 31, 102)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'rgb(0, 0, 0)' },
    },
  },
  {
    element: 'close button',
    state: 'inactive',
    property: 'color',
    app: 'var(--pane-header-text-inactive)',
    mock: 'var(--uim-head-text)',
    values: {
      default: { app: 'rgb(133, 133, 133)', mock: 'oklab(0.573312 -0.15473 0.118775)' },
      gruvbox: { app: 'rgb(165, 149, 129)', mock: 'oklab(0.599097 0.0237519 0.108889)' },
      dracula: { app: 'rgb(149, 160, 191)', mock: 'oklab(0.714247 -0.144859 0.0880269)' },
      charmmy: { app: 'rgb(90, 61, 107)', mock: 'oklab(0.572963 0.164349 -0.0024373)' },
      lisa: { app: 'rgb(90, 90, 90)', mock: 'oklab(0.131999 0.00000601494 0.00000265145)' },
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
