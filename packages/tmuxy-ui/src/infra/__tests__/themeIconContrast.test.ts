/**
 * Icon-only controls (`.tab-add` `+` and `.pane-header-close` `✕`) carry no
 * text label, so WCAG 1.4.11 holds them to at least 3:1 contrast against their
 * ground on every built-in theme face.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, mixOklab, withLightness, type Rgb } from './helpers/oklab';

const UI_DIR = resolvePath(fileURLToPath(import.meta.url), '../../../..');

type Decls = Record<string, string>;

function declsOf(block: string): Decls {
  const out: Decls = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const STYLES = readFileSync(`${UI_DIR}/src/styles.css`, 'utf8');
const ROOT = declsOf(STYLES.match(/:root\s*\{([\s\S]*?)\n\}/)![1]);
const NEW_TAB_CSS = readFileSync(`${UI_DIR}/src/components/NewTabButton.css`, 'utf8');
const PANE_HEADER_CSS = readFileSync(`${UI_DIR}/src/styles/pane-header.css`, 'utf8');
const UI_MOCK_CSS = readFileSync(`${UI_DIR}/src/stories/ui-checks/uiMock.css`, 'utf8');

interface Face {
  name: string;
  theme: string;
  mode: 'dark' | 'light';
  own: Decls;
  vars: Decls;
}

const THEME_FILES = readdirSync(`${UI_DIR}/public/themes`).filter((f) => f.endsWith('.css'));

const FACES: Face[] = THEME_FILES.flatMap((file) => {
  const css = readFileSync(`${UI_DIR}/public/themes/${file}`, 'utf8');
  const theme = file.replace(/\.css$/, '');
  return (['dark', 'light'] as const).flatMap((mode) => {
    const block = css.match(new RegExp(`:root\\.theme-${mode}\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!block) return [];
    const own =
      theme === 'default' && mode === 'dark'
        ? { ...ROOT, ...declsOf(block[1]) }
        : declsOf(block[1]);
    return [{ name: `${theme} ${mode}`, theme, mode, own, vars: { ...ROOT, ...own } }];
  });
});

function resolve(vars: Decls, value: string, depth = 0): string {
  if (depth > 20) throw new Error(`var() loop in ${value}`);
  return value.replace(
    /var\((--[\w-]+)(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g,
    (_, name: string, fallback?: string) => {
      const next = vars[name] ?? fallback;
      if (next === undefined) throw new Error(`${name} is not declared`);
      return resolve(vars, next, depth + 1);
    },
  );
}

function rgbOf(color: string): Rgb {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
  const triple = color.match(/^(?:rgba?\()?\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (triple) return [Number(triple[1]), Number(triple[2]), Number(triple[3])];
  throw new Error(`not a colour: ${color}`);
}

const colorOf = (face: Face, token: string): Rgb => rgbOf(resolve(face.vars, `var(${token})`));
const declares = (face: Face, token: string): boolean =>
  token in face.own && face.own[token] !== ROOT[token];

function blend(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha))) as Rgb;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

function headerOf(face: Face, fallback: boolean) {
  const light = face.mode === 'light';
  const pane = colorOf(face, '--term-background');
  const muted = colorOf(face, '--text-muted');
  const accent = colorOf(face, '--theme-accent');
  const toward = light ? BLACK : WHITE;
  const own = (token: string, value: Rgb) => (declares(face, token) ? colorOf(face, token) : value);
  return {
    inactiveGround: own(
      '--pane-header-bg',
      light
        ? mixOklab(pane, 0.88, BLACK)
        : fallback
          ? (pane.map((c) => Math.round(c * 0.9 + 255 * 0.1)) as Rgb)
          : withLightness(pane, (l) => Math.max(l + 0.055, 0.23)),
    ),
    activeGround: own('--pane-header-bg-active', mixOklab(accent, 0.25, BLACK)),
    inactiveText: own(
      '--pane-header-text-inactive',
      fallback
        ? mixOklab(muted, 0.55, toward)
        : withLightness(muted, (l) => (light ? Math.min(l, 0.33) : Math.max(l, 0.77))),
    ),
    activeText: own(
      '--pane-header-accent',
      own(
        '--pane-header-text-active',
        fallback ? mixOklab(accent, 0.4, WHITE) : withLightness(accent, (l) => Math.max(l, 0.7)),
      ),
    ),
  };
}

const TAB_ADD_TOKEN = NEW_TAB_CSS.match(/\.tab-add\s*\{[^}]*?\bcolor\s*:\s*var\((--[\w-]+)\)/)![1];
const INACTIVE_CLOSE_OPACITY = Number(
  PANE_HEADER_CSS.match(
    /\.pane-header-close[^{]*\{[^}]*?opacity\s*:\s*var\(--header-close-opacity,\s*([\d.]+)\)/,
  )![1],
);

describe('icon-only control contrast across theme faces', () => {
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: new-tab + and pane-header ✕ read at 3:1 or more',
    (_, face) => {
      const tabAddBgStr = resolve(face.vars, 'var(--tab-add-bg)');
      const tabAddBg =
        tabAddBgStr === 'transparent' ? colorOf(face, '--window-bg-rgb') : rgbOf(tabAddBgStr);
      const tabAddRatio = contrast(colorOf(face, TAB_ADD_TOKEN), tabAddBg);
      expect({ what: `.tab-add (${TAB_ADD_TOKEN})`, ok: tabAddRatio >= 3 }).toEqual({
        what: `.tab-add (${TAB_ADD_TOKEN})`,
        ok: true,
      });

      const activeCloseOpacity = Number(
        resolve(face.vars, 'var(--pane-header-close-opacity-active)'),
      );
      for (const fallback of [false, true]) {
        const h = headerOf(face, fallback);
        const tag = fallback ? ' (fallback)' : '';
        const inactiveRatio = contrast(
          blend(h.inactiveText, h.inactiveGround, INACTIVE_CLOSE_OPACITY),
          h.inactiveGround,
        );
        const activeRatio = contrast(
          blend(h.activeText, h.activeGround, activeCloseOpacity),
          h.activeGround,
        );
        expect({ what: `inactive ✕${tag}`, ok: inactiveRatio >= 3 }).toEqual({
          what: `inactive ✕${tag}`,
          ok: true,
        });
        expect({ what: `active ✕${tag}`, ok: activeRatio >= 3 }).toEqual({
          what: `active ✕${tag}`,
          ok: true,
        });
      }
    },
  );

  it('keeps uiMock.css aligned with .tab-add colour and .pane-header-close opacity', () => {
    const mockAddToken = UI_MOCK_CSS.match(
      /\.uim-new-tab\s*\{[^}]*?\bcolor\s*:\s*var\((--[\w-]+)\)/,
    )?.[1];
    expect(mockAddToken).toBe(TAB_ADD_TOKEN);
    const mockCloseOpacity = Number(
      UI_MOCK_CSS.match(
        /\.uim-close\s*\{[^}]*?opacity\s*:\s*var\(--uim-close-opacity,\s*([\d.]+)\)/,
      )?.[1],
    );
    expect(mockCloseOpacity).toBe(INACTIVE_CLOSE_OPACITY);
  });
});
