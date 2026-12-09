/**
 * The app and the mock compared by the text they draw: every tab's number and
 * name, every pane header's icon, title and close, every terminal run, every
 * piece of the status line, and the cursor. Each is held to the same font
 * (family, size, weight, line-height, letter-spacing), the same colour at the
 * same strength (its opacity times every opacity above it) and the same box
 * within the tolerance, so a glyph cannot drift by a weight, a size or a
 * pixel. A mismatch names the piece and both values.
 */

import { compareBox, find, sameColour, type Mismatch, type Roots } from './drawnCompare';
import { compareAhead, type AheadElement, type PaneState } from './aheadOfApp';

const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'] as const;

/**
 * One font value: the same word, or lengths within 0.01px (the cell's
 * letter-spacing is a measured fraction, rounded differently by the two).
 */
function sameFontValue(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, y] = [parseFloat(a), parseFloat(b)];
  return a.endsWith('px') && b.endsWith('px') && Math.abs(x - y) <= 0.01;
}

/** The opacity a piece is drawn at: its own times every ancestor's up to the frame. */
function strength(el: Element, root: Element): number {
  let alpha = 1;
  for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
    alpha *= Number(getComputedStyle(node).opacity);
  }
  return alpha;
}

/**
 * One piece of text: its words, font, colour, strength and box. A piece the
 * mock draws ahead of the app (`ahead`) has its colour held to both listed
 * values, where `aheadOfApp.ts` lists it on the face in force.
 */
export function compareText(
  what: string,
  app: Element,
  mock: Element,
  roots: Roots,
  tolPx: number,
  ahead?: { element: AheadElement; state: PaneState },
): Mismatch[] {
  const [a, m] = [getComputedStyle(app), getComputedStyle(mock)];
  const out: Mismatch[] = [];
  const [at, mt] = [app.textContent ?? '', mock.textContent ?? ''];
  if (at !== mt)
    out.push({ what: `${what} text`, app: JSON.stringify(at), mock: JSON.stringify(mt) });
  for (const p of FONT) {
    if (!sameFontValue(a[p], m[p])) out.push({ what: `${what} ${p}`, app: a[p], mock: m[p] });
  }
  const listed = ahead && compareAhead(what, ahead.element, ahead.state, 'color', a.color, m.color);
  if (listed) out.push(...listed);
  else if (!sameColour(a.color, m.color))
    out.push({ what: `${what} color`, app: a.color, mock: m.color });
  const [as, ms] = [strength(app, roots.app), strength(mock, roots.mock)];
  if (Math.abs(as - ms) > 0.01) {
    out.push({ what: `${what} opacity`, app: as.toFixed(2), mock: ms.toFixed(2) });
  }
  return [...out, ...compareBox(what, app, mock, roots, tolPx)];
}

/** Lists of pieces paired in order; a count that differs is the mismatch. */
function compareEach(
  what: string,
  app: Element[],
  mock: Element[],
  roots: Roots,
  tolPx: number,
): Mismatch[] {
  if (app.length !== mock.length) {
    return [{ what: `${what} count`, app: String(app.length), mock: String(mock.length) }];
  }
  return app.flatMap((el, i) =>
    compareText(`${what} ${i + 1} ${JSON.stringify(el.textContent)}`, el, mock[i], roots, tolPx),
  );
}

const all = (root: Element, selector: string) => [...root.querySelectorAll(selector)];

/** Each tab's number and name, and the glyph of its close. */
export function compareTabTexts(roots: Roots, tolPx: number): Mismatch[] {
  const app = all(roots.app, '.tab-name');
  const mock = all(roots.mock, '.uim-tab');
  return app.flatMap((tab, i) => {
    const name = `tab ${i + 1}`;
    const pair = (a: string, m: string) => [find(tab, a), find(mock[i], m)] as const;
    const [appX, mockX] = pair('.tab-close svg', '.uim-tab-x svg');
    return [
      ...compareText(`${name} number`, ...pair('.tab-icon', '.uim-tab-n'), roots, tolPx),
      ...compareText(`${name} title`, ...pair('.tab-name-label', '.uim-tab-name'), roots, tolPx),
      ...compareBox(`${name} close glyph`, appX, mockX, roots, tolPx),
      ...(sameColour(getComputedStyle(appX).color, getComputedStyle(mockX).color)
        ? []
        : [
            {
              what: `${name} close glyph color`,
              app: getComputedStyle(appX).color,
              mock: getComputedStyle(mockX).color,
            },
          ]),
    ];
  });
}

/** A pane's header text, its terminal runs row by row, and its cursor. */
export function comparePaneTexts(
  id: string,
  state: PaneState,
  appPane: Element,
  mockPane: Element,
  roots: Roots,
  tolPx: number,
): Mismatch[] {
  const name = `pane ${id}`;
  const pair = (a: string, m: string) => [find(appPane, a), find(mockPane, m)] as const;
  const appRows = all(appPane, '.terminal-line');
  const mockRows = all(mockPane, '.uim-row');
  const rows =
    appRows.length === mockRows.length
      ? appRows.flatMap((row, y) =>
          compareEach(
            `${name} row ${y + 1} run`,
            all(row, ':scope > span'),
            all(mockRows[y], ':scope > span'),
            roots,
            tolPx,
          ),
        )
      : [{ what: `${name} row count`, app: String(appRows.length), mock: String(mockRows.length) }];
  return [
    ...compareText(`${name} icon`, ...pair('.pane-tab-icon', '.uim-icon-glyph'), roots, tolPx, {
      element: 'header glyph',
      state,
    }),
    ...compareText(`${name} title text`, ...pair('.pane-tab-title', '.uim-title'), roots, tolPx, {
      element: 'header title',
      state,
    }),
    ...compareText(
      `${name} close glyph`,
      ...pair('.pane-header-close', '.uim-close'),
      roots,
      tolPx,
      { element: 'close button', state },
    ),
    ...rows,
    ...compareCursor(id, appPane, roots, tolPx),
  ];
}

/**
 * The cursor: the cell the app's overlay glides to (the pane's own
 * `.terminal-cursor`, its anchor) and the overlay's colour, beside the
 * mock's block.
 */
function compareCursor(id: string, appPane: Element, roots: Roots, tolPx: number): Mismatch[] {
  const app = appPane.querySelector('.terminal-cursor');
  const mock = roots.mock.querySelector(`.uim-term-cursor[data-pane-id="${id}"]`);
  const what = `pane ${id} cursor`;
  if (!app || !mock) {
    return !app === !mock ? [] : [{ what, app: String(!!app), mock: String(!!mock) }];
  }
  const appColour = getComputedStyle(find(roots.app.ownerDocument.body, '.smooth-cursor-shape'));
  const mockColour = getComputedStyle(mock);
  return [
    ...compareBox(what, app, mock, roots, tolPx),
    ...(sameColour(appColour.backgroundColor, mockColour.backgroundColor)
      ? []
      : [
          {
            what: `${what} backgroundColor`,
            app: appColour.backgroundColor,
            mock: mockColour.backgroundColor,
          },
        ]),
    ...compareText(`${what} glyph`, app, mock, roots, tolPx),
  ];
}

/** The status line's pieces in order (brackets, keys, labels, dots), the host and the session. */
export function compareStatusTexts(roots: Roots, tolPx: number): Mismatch[] {
  const app = all(
    roots.app,
    '.statusline-hints :is(.statusline-bracket, kbd, .statusline-hint-desc, .statusline-separator)',
  );
  const mock = all(
    roots.mock,
    '.uim-hints :is(.uim-hint-bracket, .uim-hint-key, .uim-hint-label, .uim-hint-sep)',
  );
  const pair = (a: string, m: string) => [find(roots.app, a), find(roots.mock, m)] as const;
  return [
    ...compareEach('status line piece', app, mock, roots, tolPx),
    ...compareText('status line host', ...pair('.statusline-host', '.uim-host'), roots, tolPx),
    ...compareText(
      'status line session',
      ...pair('.statusline-session', '.uim-session'),
      roots,
      tolPx,
    ),
  ];
}
