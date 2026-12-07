import { isTauri, tauriSchemeUrl } from './platform';
import type { ResolvedThemeMode, ThemeInfo, ThemeMode } from '../domain/wireSettings';
import { BUNDLED_THEMES } from '../domain/tmuxyConstants.gen';
import { DEFAULT_THEME } from './prefs';

const THEME_LINK_ID = 'tmuxy-theme';
/** The user's own `custom.css`, loaded after the theme so it wins. */
const CUSTOM_LINK_ID = 'tmuxy-custom-css';
/** The `@tmuxy-css-*` options, as one rule between the two links. */
const VARS_STYLE_ID = 'tmuxy-css-vars';

/**
 * Fired on the window when a theme or `custom.css` sheet has loaded, or
 * failed to: it may set another terminal font (`--font-mono`) or pad the
 * panes (`--pane-padding`), and the size actor measures the cell again.
 */
export const STYLESHEET_LOADED_EVENT = 'tmuxy-stylesheet-loaded';

/** The links whose sheet has neither loaded nor failed yet. */
const loading = new Set<HTMLLinkElement>();

/**
 * Whether every theme and `custom.css` sheet asked for is in (or failed):
 * until then the page's padding and terminal font are not the theme's, and
 * the size actor holds the first size it would ask tmux for.
 */
export function stylesheetsSettled(): boolean {
  return loading.size === 0;
}

function sheetLoaded(): void {
  showMode();
  window.dispatchEvent(new Event(STYLESHEET_LOADED_EVENT));
}

/** Watch `link` until its sheet is in or has failed; `onLoad` runs on a load. */
function track(link: HTMLLinkElement, onLoad: () => void, onError: () => void): void {
  loading.add(link);
  link.addEventListener('load', () => {
    loading.delete(link);
    onLoad();
  });
  link.addEventListener('error', () => {
    loading.delete(link);
    onError();
    window.dispatchEvent(new Event(STYLESHEET_LOADED_EVENT));
  });
}

/**
 * Bumped on every `css-changed` push: the href carries it as a query so the
 * browser fetches the saved file instead of answering from its cache.
 */
let cssVersion = 0;

/**
 * The stylesheets are the server's: the config dir's copy of a theme, or the
 * user's own. The web build reaches them at the app's origin; the desktop app
 * serves no HTTP and hands them out through its `tmuxycss:` scheme.
 */
function cssHref(path: string): string {
  const base = isTauri() ? tauriSchemeUrl('tmuxycss', `/${path}`) : `/${path}`;
  return cssVersion === 0 ? base : `${base}?v=${cssVersion}`;
}

/**
 * Point the stylesheet link `id` at `href`, creating it before `before` the
 * first time.
 *
 * A link that already exists is not re-pointed in place: changing its href
 * drops the old sheet at once and applies the new one only when it has
 * loaded, so for the length of a fetch — long on a phone over the LAN — the
 * page fell back to styles.css's defaults (the status line flashed green, the
 * chrome went to the built-in grey) between one theme and the next. The new
 * sheet loads in a link of its own beside the old one, and the old one goes
 * when the new one has loaded: one switch, from one theme to the other. A
 * sheet that fails to load is dropped and the old one stays.
 */
function ensureLink(id: string, href: string, before: Element | null): void {
  const current = document.getElementById(id) as HTMLLinkElement | null;
  const pending = document.querySelector<HTMLLinkElement>(`link[data-pending-for="${id}"]`);
  // The same switch asked for again (a pick, then the server's echo of it)
  // keeps loading; a different one supersedes it, and is waited for no more.
  if (pending?.getAttribute('href') === href) return;
  if (pending) {
    loading.delete(pending);
    pending.remove();
  }
  if (current && current.getAttribute('href') === href) return;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  if (!current) {
    link.id = id;
    track(link, sheetLoaded, () => {});
    if (before) document.head.insertBefore(link, before);
    else document.head.appendChild(link);
    return;
  }
  link.dataset.pendingFor = id;
  track(
    link,
    () => {
      // A superseded link's load can still arrive after it left the page.
      if (link.dataset.pendingFor !== id || !link.isConnected) return;
      delete link.dataset.pendingFor;
      current.remove();
      link.id = id;
      sheetLoaded();
    },
    () => {
      if (link.dataset.pendingFor === id) link.remove();
    },
  );
  current.after(link);
}

/**
 * The browser's own chrome in the theme's window colour: `theme-color` is
 * what a phone's browser and an installed web app tint their bars with, and
 * a fixed `#000000` left them black, or white, whatever the theme.
 */
function syncThemeColor(): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const rgb = getComputedStyle(document.documentElement).getPropertyValue('--window-bg-rgb').trim();
  if (rgb) meta.setAttribute('content', `rgb(${rgb})`);
}

/**
 * The sheet the `@tmuxy-css-*` options are written into. It sits between the
 * theme link and the custom.css link: later in the cascade than the theme at
 * the same specificity, so its variables win; earlier than `custom.css`, so
 * the user's own file still has the last word.
 */
function ensureVarsStyle(): HTMLStyleElement {
  let style = document.getElementById(VARS_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = VARS_STYLE_ID;
    document.head.insertBefore(style, document.getElementById(CUSTOM_LINK_ID));
  }
  return style;
}

let currentThemeName: string = DEFAULT_THEME.theme;

function loadTheme(name: string): void {
  currentThemeName = name;
  ensureLink(THEME_LINK_ID, cssHref(`themes/${name}.css`), ensureVarsStyle());
  ensureLink(CUSTOM_LINK_ID, cssHref('custom.css'), null);
}

/**
 * A stylesheet under the config dir was saved: fetch both again. Nothing
 * else changes — the theme name, the mode and the variables set from the
 * config all stay as they were.
 */
export function reloadThemeCss(): void {
  cssVersion += 1;
  loadTheme(currentThemeName);
}

const darkScheme = () =>
  typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

/** The operating system's dark/light setting; dark when it cannot say. */
export function systemThemeMode(): ResolvedThemeMode {
  return darkScheme()?.matches === false ? 'light' : 'dark';
}

/**
 * The palette `mode` means for `theme`. `auto` is the theme's declared default
 * when it has that palette, else the OS setting, held to the palettes it has.
 * A theme the list does not name is taken to have both and to declare none.
 */
export function resolveThemeMode(mode: ThemeMode, theme?: ThemeInfo): ResolvedThemeMode {
  if (mode !== 'auto') return mode;
  const has = (palette: ResolvedThemeMode) => theme?.modes.includes(palette) ?? true;
  const declared = theme?.defaultMode;
  if ((declared === 'dark' || declared === 'light') && has(declared)) return declared;
  const system = systemThemeMode();
  const other = system === 'dark' ? 'light' : 'dark';
  return !has(system) && has(other) ? other : system;
}

/** The shipped list until the server's arrives, so the first frame is right. */
let themes: ReadonlyArray<ThemeInfo> = BUNDLED_THEMES;
let currentMode: ThemeMode = DEFAULT_THEME.mode;
let followingSystem = false;

/**
 * The theme whose stylesheet is on the page. During a switch that is still the
 * old one: `auto` changes with the sheet, not a fetch ahead of it.
 */
function shownThemeName(): string {
  const href = document.getElementById(THEME_LINK_ID)?.getAttribute('href') ?? '';
  return /themes\/([\w-]+)\.css/.exec(href)?.[1] ?? currentThemeName;
}

/** Put the mode's class on <html>, resolved for the theme on screen. */
function showMode(): void {
  const shown = shownThemeName();
  const mode = resolveThemeMode(
    currentMode,
    themes.find((t) => t.name === shown),
  );
  const html = document.documentElement;
  html.classList.remove('theme-dark', 'theme-light');
  html.classList.add(`theme-${mode}`);
  syncThemeColor();
}

/** The server's list: what each theme's palettes and default mode are. */
export function setThemesList(list: ReadonlyArray<ThemeInfo>): void {
  if (list.length === 0) return;
  themes = list;
  showMode();
}

/** `auto` follows the theme's default, and the OS where it declares none. */
export function applyThemeMode(mode: ThemeMode): void {
  currentMode = mode;
  showMode();
  const scheme = mode === 'auto' && !followingSystem ? darkScheme() : null;
  if (scheme) {
    followingSystem = true;
    scheme.addEventListener('change', showMode);
  }
}

export function applyTheme(name: string, mode: ThemeMode): void {
  loadTheme(name);
  applyThemeMode(mode);
}

/**
 * The `@tmuxy-css-<name>` options from the config, as `--<name>` declared on
 * the root with the themes' own selectors. Each push replaces the previous
 * set, so an option removed from the config is removed from the page.
 */
export function applyCssVars(vars: Readonly<Record<string, string>>): void {
  const declarations = Object.entries(vars)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join('\n');
  ensureVarsStyle().textContent = declarations
    ? `:root.theme-dark, :root.theme-light {\n${declarations}\n}\n`
    : '';
}
