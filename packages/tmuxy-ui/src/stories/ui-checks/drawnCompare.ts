/**
 * The app and the mock compared by what they draw, not by DOM shape: each
 * piece of chrome's box relative to its own root, and the colours it is
 * painted in. A mismatch names the piece and both values. The top bar's
 * buttons are one box on every theme in the app (24 by 28, `SidebarToggle.css`,
 * `NewTabButton.css`, `AppMenu.css`), and the mock's the same; only the new
 * tab's ground and border are the theme's.
 */

import { channels } from '../colorChannels';
import { alphaOf } from '../animationStoryHelpers';
import { comparePaneTexts, compareStatusTexts, compareTabTexts } from './textCompare';

export interface Mismatch {
  what: string;
  app: string;
  mock: string;
}

/** The two roots a comparison measures from: the app's frame and the mock's. */
export interface Roots {
  app: HTMLElement;
  mock: HTMLElement;
}

type BoxKey = 'left' | 'top' | 'width' | 'height';
const BOX_KEYS: BoxKey[] = ['left', 'top', 'width', 'height'];

/**
 * How much the frames around `el` scale what it draws (`UiCheckFrame` fits
 * them to the canvas with `transform: scale()`, a motion demo zooms its stage
 * to the page's column with CSS `zoom`): the x and y factors of every
 * transform above it and the zoom it is drawn at, multiplied.
 */
function scaleAbove(el: Element): { x: number; y: number } {
  let x = el.currentCSSZoom;
  let y = el.currentCSSZoom;
  for (let node = el.parentElement; node; node = node.parentElement) {
    const transform = getComputedStyle(node).transform;
    if (transform === 'none') continue;
    const m = new DOMMatrixReadOnly(transform);
    x *= m.a;
    y *= m.d;
  }
  return { x, y };
}

/**
 * `el`'s box relative to `root`, in `root`'s own CSS px: what the screen
 * shows divided by the scale the frames are drawn at, so a tolerance of 1px
 * is 1px of the unscaled layout on any canvas.
 */
export function relativeBox(el: Element, root: Element): Record<BoxKey, number> {
  const r = el.getBoundingClientRect();
  const o = root.getBoundingClientRect();
  const s = scaleAbove(root);
  return {
    left: (r.left - o.left) / s.x,
    top: (r.top - o.top) / s.y,
    width: r.width / s.x,
    height: r.height / s.y,
  };
}

const fmtBox = (b: Record<BoxKey, number>) => BOX_KEYS.map((k) => b[k].toFixed(1)).join(',');

export function compareBox(what: string, app: Element, mock: Element, roots: Roots, tolPx: number) {
  const a = relativeBox(app, roots.app);
  const m = relativeBox(mock, roots.mock);
  const off = BOX_KEYS.some((k) => Math.abs(a[k] - m[k]) > tolPx);
  return off
    ? [{ what: `${what} box (left,top,width,height)`, app: fmtBox(a), mock: fmtBox(m) }]
    : [];
}

type Paint = 'color' | 'backgroundColor' | 'outlineColor' | 'borderTopColor' | 'borderBottomColor';

/** Channels within 1 of 255 and alpha within 0.01: a colour, whatever its notation. */
export function sameColour(a: string, b: string): boolean {
  const ca = channels(a);
  const cb = channels(b);
  return (
    Math.abs(alphaOf(a) - alphaOf(b)) <= 0.01 &&
    (alphaOf(a) === 0 || ca.every((c, i) => Math.abs(c - cb[i]) <= 1))
  );
}

function compareColour(
  what: string,
  app: CSSStyleDeclaration,
  mock: CSSStyleDeclaration,
  p: Paint,
) {
  return sameColour(app[p], mock[p]) ? [] : [{ what: `${what} ${p}`, app: app[p], mock: mock[p] }];
}

/** A property compared as computed text (gradients, shadows, widths). */
function compareText(what: string, app: string, mock: string) {
  return app === mock ? [] : [{ what, app, mock }];
}

export function find(root: Element, selector: string): Element {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`nothing drawn for ${selector}`);
  return el;
}

/** A pane: its card, header, title, close, text, and the paint of each. */
function comparePane(id: string, roots: Roots, tolPx: number): Mismatch[] {
  const appPane = find(roots.app, `.pane-layout-item[data-pane-id="${id}"]`);
  const mockPane = find(roots.mock, `.uim-pane[data-pane-id="${id}"]`);
  const pair = (app: string, mock: string) => [find(appPane, app), find(mockPane, mock)] as const;
  const [appHead, mockHead] = pair('.pane-header', '.uim-head');
  const [appTitle, mockTitle] = pair('.pane-tab-title', '.uim-title');
  // A stack's folded card draws its header alone: the app has no text there,
  // and the mock hides its own.
  const folded = appPane.classList.contains('pane-stack-card');
  const text = folded
    ? compareText(
        `pane ${id} text`,
        'hidden',
        getComputedStyle(find(mockPane, '.uim-text-area')).visibility,
      )
    : compareBox(`pane ${id} text`, ...pair('[role=log]', '.uim-text'), roots, tolPx);
  const out: Mismatch[] = [
    ...compareBox(`pane ${id}`, appPane, mockPane, roots, tolPx),
    ...compareBox(`pane ${id} header`, appHead, mockHead, roots, tolPx),
    ...compareBox(`pane ${id} title`, appTitle, mockTitle, roots, tolPx),
    ...compareBox(`pane ${id} close`, ...pair('.pane-header-close', '.uim-close'), roots, tolPx),
    ...text,
  ];
  // In a stack the mock draws a pane's surface on a child it can stand in (mockStack.css).
  const mockSurface = mockPane.querySelector(':scope > .uim-stack-card') ?? mockPane;
  const [ap, mp] = [getComputedStyle(appPane), getComputedStyle(folded ? mockPane : mockSurface)];
  const [ah, mh] = [getComputedStyle(appHead), getComputedStyle(mockHead)];
  const [aLine, mLine] = [
    getComputedStyle(appHead, '::after'),
    getComputedStyle(mockHead, '::after'),
  ];
  out.push(
    ...compareColour(`pane ${id} surface`, ap, mp, 'backgroundColor'),
    ...compareColour(`pane ${id} outline`, ap, mp, 'outlineColor'),
    ...compareText(`pane ${id} outline width`, ap.outlineWidth, mp.outlineWidth),
    ...compareText(`pane ${id} backgroundClip`, ap.backgroundClip, mp.backgroundClip),
    ...compareText(`pane ${id} ring (box-shadow)`, ap.boxShadow, mp.boxShadow),
    ...compareColour(`pane ${id} header`, ah, mh, 'backgroundColor'),
    ...compareText(`pane ${id} header backgroundImage`, ah.backgroundImage, mh.backgroundImage),
    ...compareColour(`pane ${id} header bottom line`, aLine, mLine, 'borderBottomColor'),
    ...compareText(
      `pane ${id} header bottom line width`,
      aLine.borderBottomWidth,
      mLine.borderBottomWidth,
    ),
    ...compareColour(
      `pane ${id} title`,
      getComputedStyle(appTitle),
      getComputedStyle(mockTitle),
      'color',
    ),
    ...comparePaneTexts(id, appPane, mockPane, roots, tolPx, folded),
  );
  return out;
}

function compareTabs(roots: Roots, tolPx: number): Mismatch[] {
  const app = [...roots.app.querySelectorAll('.tab-name')];
  const mock = [...roots.mock.querySelectorAll('.uim-tab')];
  if (app.length !== mock.length) {
    return [{ what: 'tab count', app: String(app.length), mock: String(mock.length) }];
  }
  return app.flatMap((tab, i) => {
    const [a, m] = [getComputedStyle(tab), getComputedStyle(mock[i])];
    const name = `tab ${i + 1}`;
    return [
      ...compareBox(name, tab, mock[i], roots, tolPx),
      ...compareColour(name, a, m, 'color'),
      ...compareColour(name, a, m, 'backgroundColor'),
      ...compareColour(name, a, m, 'outlineColor'),
      ...compareText(
        `${name} outline`,
        `${a.outlineStyle} ${a.outlineWidth}`,
        `${m.outlineStyle} ${m.outlineWidth}`,
      ),
      ...compareText(`${name} shadow`, a.boxShadow, m.boxShadow),
    ];
  });
}

/** The top bar's buttons, app selector beside the mock's, in the bar's order. */
const BAR_BUTTONS = [
  ['menu', '.app-menu-button'],
  ['left sidebar', '.sidebar-toggle-left'],
  ['new tab', '.tab-add'],
  ['tab overview', '.tab-overview-toggle'],
  ['right sidebar', '.sidebar-toggle-right'],
] as const;

/**
 * Each top bar button: its box, its glyph's box, the colour it is drawn in,
 * its ground and its border (charmmy's new tab is a dashed round button).
 */
function compareBar(roots: Roots, tolPx: number): Mismatch[] {
  return BAR_BUTTONS.flatMap(([name, selector]) => {
    const app = find(roots.app, selector);
    const mock = find(roots.mock, `[data-bar-button="${name}"]`);
    const [a, m] = [getComputedStyle(app), getComputedStyle(mock)];
    const what = `${name} button`;
    const [appGlyph, mockGlyph] = [app.querySelector('svg'), mock.querySelector('svg')];
    return [
      ...compareBox(what, app, mock, roots, tolPx),
      ...(appGlyph && mockGlyph
        ? compareBox(`${what} glyph`, appGlyph, mockGlyph, roots, tolPx)
        : compareText(`${what} glyph`, String(!!appGlyph), String(!!mockGlyph))),
      ...compareColour(what, a, m, 'color'),
      ...compareColour(what, a, m, 'backgroundColor'),
      ...compareText(
        `${what} border`,
        `${a.borderTopStyle} ${a.borderTopWidth} ${a.borderRadius}`,
        `${m.borderTopStyle} ${m.borderTopWidth} ${m.borderRadius}`,
      ),
      ...(a.borderTopStyle === 'none'
        ? []
        : compareColour(`${what} border`, a, m, 'borderTopColor')),
    ];
  });
}

function compareStatus(roots: Roots, tolPx: number): Mismatch[] {
  const app = find(roots.app, '.tmux-status-bar');
  const mock = find(roots.mock, '.uim-status');
  const [a, m] = [getComputedStyle(app), getComputedStyle(mock)];
  return [
    ...compareBox('status line', app, mock, roots, tolPx),
    ...compareColour('status line', a, m, 'backgroundColor'),
    ...compareText('status line backgroundImage', a.backgroundImage, m.backgroundImage),
  ];
}

/**
 * Every pane, every tab, the top bar's buttons and the status line, their
 * boxes, paint and text (`textCompare.ts`); empty when the two draw alike.
 */
export function compareDrawn(roots: Roots, paneIds: string[], tolPx = 1): Mismatch[] {
  return [
    ...paneIds.flatMap((id) => comparePane(id, roots, tolPx)),
    ...compareTabs(roots, tolPx),
    ...compareTabTexts(roots, tolPx),
    ...compareBar(roots, tolPx),
    ...compareStatus(roots, tolPx),
    ...compareStatusTexts(roots, tolPx),
  ];
}

export const describeMismatches = (list: Mismatch[]): string =>
  list.map((m) => `${m.what}: app ${m.app}, mock ${m.mock}`).join('\n');
