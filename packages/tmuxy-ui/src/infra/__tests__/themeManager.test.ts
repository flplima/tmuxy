import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  applyCssVars,
  applyTheme,
  applyThemeMode,
  reloadThemeCss,
  resolveThemeMode,
  setThemesList,
  systemThemeMode,
} from '../themeManager';
import { parseThemeMode } from '../../domain/wireSettings';

const links = () =>
  [...document.head.querySelectorAll('link[rel="stylesheet"]')].map((l) => ({
    id: l.id,
    href: l.getAttribute('href'),
  }));

/** What the browser does when a pending stylesheet arrives (jsdom fetches none). */
const loadPending = () =>
  document.head
    .querySelectorAll('link[data-pending-for]')
    .forEach((link) => link.dispatchEvent(new Event('load')));

describe('themeManager', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.documentElement.removeAttribute('style');
  });

  it('loads the theme, the config variables and custom.css in that order, and re-fetches on a css-changed push', () => {
    applyTheme('nord', 'dark');
    expect(links()).toEqual([
      { id: 'tmuxy-theme', href: '/themes/nord.css' },
      { id: 'tmuxy-custom-css', href: '/custom.css' },
    ]);
    // The cascade order is the precedence: theme < config variables < custom.css.
    expect([...document.head.children].map((el) => el.id)).toEqual([
      'tmuxy-theme',
      'tmuxy-css-vars',
      'tmuxy-custom-css',
    ]);

    // The href has to change, or the browser answers from its cache and the
    // save never shows. The theme stays the one the user picked.
    reloadThemeCss();
    loadPending();
    expect(links()).toEqual([
      { id: 'tmuxy-theme', href: '/themes/nord.css?v=1' },
      { id: 'tmuxy-custom-css', href: '/custom.css?v=1' },
    ]);

    applyTheme('gruvbox', 'dark');
    loadPending();
    expect(links()[0].href).toBe('/themes/gruvbox.css?v=1');
    expect(links()).toHaveLength(2);
  });

  // Re-pointing the one link dropped the old sheet before the new one had
  // arrived: for the length of the fetch the page was on styles.css's
  // defaults, the status line green whatever either theme said.
  it('keeps the old theme on screen until the new one has loaded, and keeps it when the new one fails', () => {
    // The cache-busting `?v=` an earlier test's reload left is not this test's.
    const sheets = () => links().map((l) => ({ ...l, href: l.href?.replace(/\?v=\d+$/, '') }));
    applyTheme('nord', 'dark');
    applyTheme('gruvbox', 'dark');
    expect(sheets().map((l) => l.href)).toEqual([
      '/themes/nord.css',
      '/themes/gruvbox.css',
      '/custom.css',
    ]);
    expect(sheets()[0].id).toBe('tmuxy-theme');

    // A quicker second pick supersedes the switch still loading.
    applyTheme('dracula', 'dark');
    expect(sheets().map((l) => l.href)).toEqual([
      '/themes/nord.css',
      '/themes/dracula.css',
      '/custom.css',
    ]);
    loadPending();
    expect(sheets()).toEqual([
      { id: 'tmuxy-theme', href: '/themes/dracula.css' },
      { id: 'tmuxy-custom-css', href: '/custom.css' },
    ]);

    applyTheme('missing', 'dark');
    document.head.querySelector('link[data-pending-for]')?.dispatchEvent(new Event('error'));
    expect(sheets()[0]).toEqual({ id: 'tmuxy-theme', href: '/themes/dracula.css' });
    expect(sheets()).toHaveLength(2);
  });

  // A pick applies the theme at once, and the server's echo of it applies it
  // again. The second call dropped the link still loading for a new one; when
  // the dropped link's load arrived anyway, it removed the theme on screen and
  // took the theme's id off the page with it.
  it('keeps the theme link on the page when a switch is asked for twice, or a dropped link reports its load', () => {
    const sheets = () => links().map((l) => ({ ...l, href: l.href?.replace(/\?v=\d+$/, '') }));
    const theme = () =>
      document
        .getElementById('tmuxy-theme')
        ?.getAttribute('href')
        ?.replace(/\?v=\d+$/, '');
    const pending = () => document.head.querySelector<HTMLLinkElement>('link[data-pending-for]');
    applyTheme('nord', 'dark');
    loadPending();

    applyTheme('gruvbox', 'dark');
    const first = pending();
    applyTheme('gruvbox', 'dark');
    expect(pending()).toBe(first);
    first?.dispatchEvent(new Event('load'));
    expect(sheets()).toEqual([
      { id: 'tmuxy-theme', href: '/themes/gruvbox.css' },
      { id: 'tmuxy-custom-css', href: '/custom.css' },
    ]);

    applyTheme('nord', 'dark');
    const dropped = pending();
    applyTheme('dracula', 'dark');
    dropped?.dispatchEvent(new Event('load'));
    expect(theme()).toBe('/themes/gruvbox.css');
    loadPending();
    expect(theme()).toBe('/themes/dracula.css');
    expect(sheets()).toHaveLength(2);
  });

  it("tints the browser's own bars with the theme's window colour", () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#000000';
    document.head.appendChild(meta);
    document.documentElement.style.setProperty('--window-bg-rgb', '40, 42, 54');
    applyThemeMode('dark');
    expect(meta.content).toBe('rgb(40, 42, 54)');
  });

  it('declares the config variables with the themes own selectors and drops the ones a later push lost', () => {
    const rule = () => document.getElementById('tmuxy-css-vars')?.textContent ?? '';
    applyCssVars({ 'term-background': '#101010', 'accent-blue': 'red' });
    expect(rule()).toBe(
      ':root.theme-dark, :root.theme-light {\n  --term-background: #101010;\n  --accent-blue: red;\n}\n',
    );

    applyCssVars({ 'term-background': '#202020' });
    expect(rule()).toContain('--term-background: #202020;');
    expect(rule()).not.toContain('accent-blue');
    applyCssVars({});
    expect(rule()).toBe('');
  });

  it('auto resolves to the OS scheme and the class on <html> is the resolved one', () => {
    expect(parseThemeMode('auto')).toBe('auto');
    expect(parseThemeMode('light')).toBe('light');
    expect(parseThemeMode('dark')).toBe('dark');
    expect(parseThemeMode('anything else')).toBe('auto');
    // jsdom has no matchMedia: the OS scheme is unknown, and dark is the answer.
    expect(systemThemeMode()).toBe('dark');
    applyThemeMode('auto');
    expect(document.documentElement.classList.contains('theme-dark')).toBe(true);
    applyThemeMode('light');
    expect(document.documentElement.classList.contains('theme-light')).toBe(true);
    expect(document.documentElement.classList.contains('theme-dark')).toBe(false);
  });

  it("auto draws the theme's declared default over the OS, and follows the OS without one", () => {
    // An OS in light mode that a test can turn dark.
    let osDark = false;
    const listeners: Array<() => void> = [];
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return osDark;
      },
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    }));
    const theme = (name: string, modes: string[], defaultMode: string | null) => ({
      name,
      displayName: name,
      modes,
      defaultMode,
    });
    const both = ['dark', 'light'];

    expect(resolveThemeMode('auto', theme('a', both, 'dark'))).toBe('dark');
    expect(resolveThemeMode('auto', theme('a', both, null))).toBe('light');
    // A default the theme has no palette for is not drawn.
    expect(resolveThemeMode('auto', theme('a', ['light'], 'dark'))).toBe('light');
    // Nor is an OS setting it has no palette for.
    expect(resolveThemeMode('auto', theme('a', ['dark'], null))).toBe('dark');
    expect(resolveThemeMode('light', theme('a', ['dark'], 'dark'))).toBe('light');

    const drawn = () =>
      document.documentElement.classList.contains('theme-dark') ? 'dark' : 'light';
    // The shipped list answers before the server does.
    applyTheme('nord', 'auto');
    expect(drawn()).toBe('dark');

    // A switch changes the mode with the stylesheet, not ahead of it.
    setThemesList([theme('nord', both, 'dark'), theme('plain', both, null)]);
    applyTheme('plain', 'auto');
    expect(drawn()).toBe('dark');
    loadPending();
    expect(drawn()).toBe('light');

    osDark = true;
    listeners.forEach((listener) => listener());
    expect(drawn()).toBe('dark');

    // A list that arrives with a default for the theme on screen applies it.
    setThemesList([theme('plain', both, 'light')]);
    expect(drawn()).toBe('light');
    vi.unstubAllGlobals();
  });
});
