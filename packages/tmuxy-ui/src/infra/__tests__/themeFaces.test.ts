/**
 * The rules every theme face keeps (public/themes/*.css).
 *
 * A theme is only a re-declaration of the token names `styles.css` reads:
 * nothing is drawn differently per theme. So each face declares the whole
 * palette (the base's, which is the default dark face), adds nothing but tokens `styles.css`
 * declares or helpers of its own (`--fallout-fg`), and picks values that keep
 * the design's rules — status line text and the accent readable at 4.5:1,
 * and on a dark face the chrome a step lighter than the panes.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, luminance, mixOklab, withLightness, type Rgb } from './helpers/oklab';

/** The tmuxy-ui package. Not `new URL(…, import.meta.url)`: Vite rewrites that into an asset import. */
const UI_DIR = resolvePath(fileURLToPath(import.meta.url), '../../../..');

type Decls = Record<string, string>;

function declsOf(block: string): Decls {
  const out: Decls = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const STYLES = readFileSync(`${UI_DIR}/src/styles.css`, 'utf8');
const ROOT_BODY = STYLES.match(/:root\s*\{([\s\S]*?)\n\}/)![1];
const ROOT = declsOf(ROOT_BODY);

interface Face {
  name: string;
  theme: string;
  mode: 'dark' | 'light';
  own: Decls;
  vars: Decls;
}

const THEME_FILES = readdirSync(`${UI_DIR}/public/themes`).filter((f) => f.endsWith('.css'));

function facesOf(file: string): Face[] {
  const css = readFileSync(`${UI_DIR}/public/themes/${file}`, 'utf8');
  const theme = file.replace(/\.css$/, '');
  return (['dark', 'light'] as const).flatMap((mode) => {
    const block = css.match(new RegExp(`:root\\.theme-${mode}\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!block) return [];
    // The default dark face is the base styles.css :root; its block holds
    // only what the base does not declare.
    const own =
      theme === 'default' && mode === 'dark'
        ? { ...ROOT, ...declsOf(block[1]) }
        : declsOf(block[1]);
    return [{ name: `${theme} ${mode}`, theme, mode, own, vars: { ...ROOT, ...own } }];
  });
}

const FACES = THEME_FILES.flatMap(facesOf);
const DEFAULT_DARK = FACES.find((f) => f.name === 'default dark')!;
const DEFAULT_LIGHT = FACES.find((f) => f.name === 'default light')!;

/**
 * The chrome's shapes (styles.css): tokens the base declares with the plain
 * look, which a face sets only when it changes them.
 */
const SHAPES = declsOf(ROOT_BODY.slice(ROOT_BODY.indexOf("/* The chrome's shapes")));

/**
 * The palette a face declares: the base tokens the default light face swaps
 * out, and what the default dark face adds to the base, less the shapes.
 */
const PALETTE = [
  ...Object.keys(DEFAULT_LIGHT.own).filter((name) => name in ROOT && !(name in SHAPES)),
  ...Object.keys(DEFAULT_DARK.own).filter((name) => !(name in ROOT)),
];

/** A token's value with every `var()` in it resolved against the face. */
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

function rgbOf(color: string): [number, number, number] {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex)
    return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number];
  const triple = color.match(/^(?:rgba?\()?\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (triple) return [Number(triple[1]), Number(triple[2]), Number(triple[3])];
  throw new Error(`not a colour: ${color}`);
}

function colorOf(face: Face, token: string): [number, number, number] {
  return rgbOf(resolve(face.vars, `var(${token})`));
}

/**
 * The opaque colours a list of background layers paints with (a hex, or an
 * rgb() without alpha); translucent ones and `transparent` are left out.
 */
function opaqueInks(face: Face, token: string): Rgb[] {
  const value = resolve(face.vars, `var(${token})`);
  return [...value.matchAll(/#[0-9a-f]{6}\b|rgb\(\s*\d+[,\s]+\d+[,\s]+\d+\s*\)/gi)].map((m) =>
    rgbOf(m[0]),
  );
}

/** Whether the face's own block sets `token` (the default dark face is the base's :root). */
function declares(face: Face, token: string): boolean {
  return token in face.own && face.own[token] !== ROOT[token];
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/**
 * A pane header's colours on a face, as styles.css derives them: the ground
 * the pane's colour a step lighter (0.055 in oklch lightness, to 0.23 at
 * least; 12% toward black on a light face), the active one the accent 75% of
 * the way to black; the quiet text `--text-muted` at an oklch lightness of at
 * least 0.77 (at most 0.33 on a light face), a group's
 * member shown a step (0.12) stronger, and the active text the accent at a
 * lightness of at least 0.7. `fallback` is what a webview without relative
 * colours draws instead: the text taken toward white (black) by a share.
 */
function headerOf(face: Face, fallback = false) {
  const derived = deriveHeader(face, fallback);
  // A face that sets a header colour of its own (lisa) draws that one, in a
  // webview without relative colours too: its block outranks the fallback's.
  const own = (token: string, value: Rgb) => (declares(face, token) ? colorOf(face, token) : value);
  return {
    inactiveGround: own('--pane-header-bg', derived.inactiveGround),
    activeGround: own('--pane-header-bg-active', derived.activeGround),
    inactiveText: own('--pane-header-text-inactive', derived.inactiveText),
    shownText: own('--pane-header-text-shown', derived.shownText),
    activeText: own('--pane-header-accent', own('--pane-header-text-active', derived.activeText)),
  };
}

function headerGround(pane: Rgb, light: boolean, fallback: boolean): Rgb {
  if (light) return mixOklab(pane, 0.88, BLACK);
  if (fallback) return pane.map((c) => Math.round(c * 0.9 + 255 * 0.1)) as Rgb;
  return withLightness(pane, (l) => Math.max(l + 0.055, 0.23));
}

function deriveHeader(face: Face, fallback: boolean) {
  const light = face.mode === 'light';
  const muted = colorOf(face, '--text-muted');
  const accent = colorOf(face, '--theme-accent');
  const toward = light ? BLACK : WHITE;
  const inactiveText = fallback
    ? mixOklab(muted, 0.55, toward)
    : withLightness(muted, (l) => (light ? Math.min(l, 0.33) : Math.max(l, 0.77)));
  const shownText = fallback
    ? mixOklab(muted, light ? 0.35 : 0.3, toward)
    : withLightness(inactiveText, (l) => l + (light ? -0.12 : 0.12));
  return {
    inactiveGround: headerGround(colorOf(face, '--term-background'), light, fallback),
    activeGround: mixOklab(accent, 0.25, BLACK),
    inactiveText,
    shownText,
    activeText: fallback
      ? mixOklab(accent, 0.4, WHITE)
      : withLightness(accent, (l) => Math.max(l, 0.7)),
  };
}

/** Each text of a pane header on its ground, with relative colours and without. */
function headerContrasts(face: Face): Record<string, number> {
  const out: Record<string, number> = {};
  for (const fallback of [false, true]) {
    const h = headerOf(face, fallback);
    const tag = fallback ? ' (no relative colours)' : '';
    out[`inactive header text${tag}`] = contrast(h.inactiveText, h.inactiveGround);
    out[`group member shown, inactive pane${tag}`] = contrast(h.shownText, h.inactiveGround);
    out[`active header text${tag}`] = contrast(h.activeText, h.activeGround);
  }
  return out;
}

describe('theme faces', () => {
  it('finds every theme with both faces', () => {
    expect(THEME_FILES.length).toBeGreaterThanOrEqual(7);
    expect(FACES).toHaveLength(THEME_FILES.length * 2);
  });

  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s declares the whole palette, and nothing it may not',
    (_, face) => {
      const missing = PALETTE.filter((name) => !(name in face.own));
      expect(missing).toEqual([]);
      // Extra names are tokens styles.css already reads, or the theme's own
      // helpers, prefixed with its name (`--fallout-fg`).
      const prefix = `--${face.theme}-`;
      const stray = Object.keys(face.own).filter(
        (name) => !PALETTE.includes(name) && !(name in ROOT) && !name.startsWith(prefix),
      );
      expect(stray).toEqual([]);
    },
  );

  it.each(THEME_FILES)('%s loads nothing from another origin', (file) => {
    // The page's content security policy takes stylesheets and fonts from the
    // app alone: an `@import` of a web font fails the whole sheet, and the
    // theme never applies. A theme's font ships with the app (fonts/).
    const css = readFileSync(`${UI_DIR}/public/themes/${file}`, 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    expect(css).not.toMatch(/@import|url\(\s*['"]?(https?:)?\/\//);
  });

  it.each(THEME_FILES)('%s only re-declares tokens', (file) => {
    // Every rule is a face's token block, but for the plain `:root` one that
    // names the mode Auto draws; no theme restyles an element.
    const css = readFileSync(`${UI_DIR}/public/themes/${file}`, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/:root\s*\{\s*--theme-default-mode:\s*(dark|light);\s*\}/, '');
    const selectors = [...css.matchAll(/([^{}@;]+)\{/g)].map((m) => m[1].trim());
    expect(selectors.every((s) => /^:root(\.theme-(dark|light))?$/.test(s))).toBe(true);
  });

  // The design's standard: the active pane's outline is the accent stepped
  // back to 60% toward the panes. A face that leaves the outline to the base
  // keeps it the accent.
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: the active pane outline is the accent, stepped back toward the panes',
    (_, face) => {
      const accent = colorOf(face, '--theme-accent');
      const pane = colorOf(face, '--term-background');
      const near = (a: number[], b: number[]) => a.every((c, i) => Math.abs(c - b[i]) <= 1);
      const mix = (share: number) =>
        accent.map((c, i) => Math.round(c * share + pane[i] * (1 - share)));
      if (!('--pane-focus-border' in face.own)) {
        expect(colorOf(face, '--pane-focus-border')).toEqual(accent);
        return;
      }
      expect({ outline: near(colorOf(face, '--pane-focus-border'), mix(0.6)) }).toEqual({
        outline: true,
      });
    },
  );

  // The line under a pane header: the quiet text 30% over the header, and
  // the active outline's colour under the active one. A face that lays a
  // pattern of its own over its headers (charmmy, lisa) picks lines of its
  // own, which read against the header or, where the header is as dark as
  // its ink, against the pane under it.
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: the line under each pane header reads',
    (_, face) => {
      const h = headerOf(face);
      const pane = colorOf(face, '--term-background');
      const own = (face.own['--pane-header-pattern'] ?? 'none') !== 'none';
      const line = own
        ? colorOf(face, '--pane-header-border')
        : mixOklab(h.inactiveText, 0.3, h.inactiveGround);
      const activeLine = colorOf(face, '--pane-header-border-active');
      if (!own) expect(activeLine).toEqual(colorOf(face, '--pane-focus-border'));
      const reads = (c: Rgb, ground: Rgb) =>
        Math.max(contrast(c, ground), own ? contrast(c, pane) : 0) >= 1.3;
      expect({ inactive: reads(line, h.inactiveGround) }).toEqual({ inactive: true });
      expect({ active: reads(activeLine, h.activeGround) }).toEqual({ active: true });
    },
  );

  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: the status line and the accent read at 4.5:1',
    (_, face) => {
      const ratios = {
        'status line text on its band': contrast(
          colorOf(face, '--text-dark'),
          colorOf(face, '--tmux-status-bg'),
        ),
        // The inverse chips: the accent on the pane ground.
        'accent on the panes': contrast(
          colorOf(face, '--theme-accent'),
          colorOf(face, '--term-background'),
        ),
        // The active tab: the accent on the chrome.
        'accent on the chrome': contrast(
          colorOf(face, '--theme-accent'),
          colorOf(face, '--window-bg-rgb'),
        ),
      };
      for (const [what, ratio] of Object.entries(ratios)) {
        expect({ what, ok: ratio >= 4.5 }).toEqual({ what, ok: true });
      }
    },
  );

  // The chrome's text is quiet by tier, never by opacity: each tier is a
  // colour that still reads at 4.5:1 on every ground it is drawn on — the
  // chrome (the strip, the tree's tab rows), the panes, the tree's pane rows
  // (--bg-medium), and the keyboard cursor's band in the tree (--bg-highlight).
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: every text tier reads at 4.5:1 on the grounds it is drawn on',
    (_, face) => {
      const pairs: Array<[string, string]> = [
        ['--text-primary', '--window-bg-rgb'],
        ['--text-primary', '--bg-medium'],
        ['--text-primary', '--term-background'],
        ['--text-primary', '--bg-dark-alt'],
        ['--text-secondary', '--window-bg-rgb'],
        ['--text-secondary', '--bg-medium'],
        ['--text-dimmed', '--window-bg-rgb'],
        ['--text-dimmed', '--bg-medium'],
        ['--text-dimmed', '--term-background'],
        ['--text-quiet', '--window-bg-rgb'],
        ['--text-quiet', '--bg-medium'],
        ['--theme-accent', '--bg-medium'],
        ['--text-primary', '--bg-highlight'],
        ['--theme-accent', '--bg-highlight'],
      ];
      for (const [fg, bg] of pairs) {
        const what = `${fg} on ${bg}`;
        const ratio = contrast(colorOf(face, fg), colorOf(face, bg));
        expect({ what, ok: ratio >= 4.5 }).toEqual({ what, ok: true });
      }
      // A pane's header: every text on its ground, in a browser with
      // relative colours and in a webview without them (the fallback).
      for (const [what, ratio] of Object.entries(headerContrasts(face))) {
        expect({ what, ok: ratio >= 4.5 }).toEqual({ what, ok: true });
      }
    },
  );

  // The header of a pane without the keyboard is a lighter band over its
  // text on a dark face. That pane is the theme's colour at 70% over the
  // chrome, so it is lighter itself than --term-background. lisa draws its
  // header with edges and pinstripes on the pane's own ink instead, and
  // gruvbox takes half the others' step.
  it.each(
    FACES.filter((f) => f.mode === 'dark' && f.theme !== 'lisa').map((f) => [f.name, f] as const),
  )('%s: an inactive pane header is visibly lighter than its pane', (_, face) => {
    const term = colorOf(face, '--term-background');
    const chrome = colorOf(face, '--window-bg-rgb');
    const drawn = term.map((c, i) => Math.round(c * 0.7 + chrome[i] * 0.3)) as Rgb;
    const step = face.theme === 'gruvbox' ? 1.06 : 1.12;
    for (const fallback of [false, true]) {
      const ground = headerOf(face, fallback).inactiveGround;
      expect(luminance(ground)).toBeGreaterThan(luminance(drawn));
      expect({ visible: contrast(ground, drawn) >= step }).toEqual({ visible: true });
    }
  });

  // A pattern laid over a pane header in a colour of its own (lisa's edges
  // and pinstripes) is drawn on the header's ground, never in it: in ink on
  // an ink ground the active header was a black bar, its pinstripes gone.
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: an opaque pattern on a pane header stands off its ground',
    (_, face) => {
      const h = headerOf(face);
      const grounds: Array<[string, string, Rgb]> = [
        ['inactive', '--pane-header-pattern', h.inactiveGround],
        ['active', '--pane-header-pattern-active', h.activeGround],
        ['group member shown', '--pane-group-shown-pattern-active', h.activeGround],
      ];
      for (const [what, token, ground] of grounds) {
        for (const ink of opaqueInks(face, token)) {
          expect({ what, ok: contrast(ink, ground) >= 3 }).toEqual({ what, ok: true });
        }
      }
    },
  );

  // A window drawn as a hard pattern (lisa's checker, its ink on its paper)
  // would sit under a docked sidebar's rows: the column takes a ground of its
  // own. A soft one (charmmy's dots, a step off the window) may show through.
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: a docked sidebar reads over the window behind it',
    (_, face) => {
      const window = colorOf(face, '--window-bg-rgb');
      const hard = opaqueInks(face, '--window-bg-image').some((ink) => contrast(ink, window) >= 3);
      if (!hard) return;
      const ground = resolve(face.vars, 'var(--sidebar-bg)');
      expect({ opaque: /^(#[0-9a-f]{6}|rgb\()/i.test(ground) }).toEqual({ opaque: true });
      expect(contrast(colorOf(face, '--text-primary'), rgbOf(ground))).toBeGreaterThanOrEqual(4.5);
    },
  );

  // A needs-input or error mark is a graphic, held to 3:1 on every ground it
  // sits on: the plain marks (--accent-orange, --error-color) on the tab strip
  // and an inactive pane header, and the marks on the active ground
  // (--mark-input-active, --mark-error-active, the base's orange and red) on
  // the current tab, and on the active pane header (--mark-*-header, the
  // tab's unless a theme fills the header alone). lisa's ink tab hid them in
  // ink, charmmy's accent tab and header hid its pink and orange ones until it
  // drew them white, and nord's dark red sank into its chrome.
  const markGrounds = (f: Face): Array<[string, string, Rgb]> => {
    const window = colorOf(f, '--window-bg-rgb');
    const tab = resolve(f.vars, 'var(--tab-bg-active)');
    const h = headerOf(f);
    return [
      ['--accent-orange', 'tab strip', window],
      ['--error-color', 'tab strip', window],
      ['--accent-orange', 'inactive header', h.inactiveGround],
      ['--error-color', 'inactive header', h.inactiveGround],
      ...['--mark-input-active', '--mark-error-active'].map((mark): [string, string, Rgb] => [
        mark,
        'active tab',
        tab === 'transparent' ? window : rgbOf(tab),
      ]),
      ['--mark-input-header', 'active header', h.activeGround],
      ['--mark-error-header', 'active header', h.activeGround],
    ];
  };
  it.each(FACES.map((f) => [f.name, f] as const))(
    '%s: a state mark reads at 3:1 on the tabs and the pane headers',
    (_, face) => {
      for (const [mark, where, ground] of markGrounds(face)) {
        const what = `${mark} on the ${where}`;
        expect({ what, ok: contrast(colorOf(face, mark), ground) >= 3 }).toEqual({
          what,
          ok: true,
        });
      }
    },
  );

  // Lisa's sheet: hard corners, 2px edges, flat paper. The shared tree rows
  // were rounded and the minimized pill a grey chip on a soft shadow; its
  // shapes square the one and draw the other as paper with an ink edge.
  it.each(FACES.filter((f) => f.theme === 'lisa').map((f) => [f.name, f] as const))(
    '%s: its sidebar rows and its float pill keep hard corners and flat paper',
    (_, face) => {
      expect(parseFloat(resolve(face.vars, 'var(--tree-row-radius)'))).toBe(0);
      expect(resolve(face.vars, 'var(--float-pill-shadow)')).toBe('none');
      expect(colorOf(face, '--float-pill-bg')).toEqual(colorOf(face, '--term-background'));
      expect(colorOf(face, '--border-light')).toEqual(colorOf(face, '--term-foreground'));
    },
  );

  it.each(FACES.filter((f) => f.mode === 'dark').map((f) => [f.name, f] as const))(
    '%s: the chrome is a step lighter than the panes',
    (_, face) => {
      expect(luminance(colorOf(face, '--window-bg-rgb'))).toBeGreaterThan(
        luminance(colorOf(face, '--term-background')),
      );
    },
  );
});
