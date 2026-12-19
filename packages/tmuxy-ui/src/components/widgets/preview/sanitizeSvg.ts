/**
 * Turn a mermaid-rendered SVG string into a node that cannot run anything.
 *
 * Markdown is rendered in the APP's own origin, not in the sandboxed iframe a
 * page gets, so anything that executes here can POST tmux commands exactly as
 * the app does. Mermaid draws in a frame of its own (`drawMermaid.ts`) and
 * sanitizes each label, but it has had bypasses before and the blast radius on
 * this side of the boundary is a shell. So what comes back is treated as
 * hostile, and only what a diagram is drawn with is kept:
 *
 * - **`DOMParser` with `text/html`** builds the tree in an inert document:
 *   nothing in it runs while it is parsed, unlike `innerHTML`, where an inline
 *   handler on a rendered element does. Not `image/svg+xml`: that is a strict
 *   XML parse, and mermaid's output is not well-formed XML (it puts HTML such as
 *   `<br>` and `&nbsp;` in its labels), so the whole diagram was rejected.
 * - **Elements are allowed by name and namespace, not refused by name.** Out
 *   of a label, an element stays only when it is SVG (`SVG_TAGS`: shapes,
 *   text, paint servers, filter effects); anything else goes with what is in
 *   it — `<script>`, `<feImage>`, SVG's animation elements (one can write
 *   `href="javascript:…"` onto a link AFTER this walk has passed it), and any
 *   HTML the parser put in the SVG. `<title>` and `<desc>` are kept as their
 *   text alone: the HTML parser builds HTML inside them, exactly as it does
 *   inside a `<foreignObject>`, so `<desc><img src=…>` would otherwise be a
 *   live `<img>`.
 *
 *   `<foreignObject>` STAYS, and that is a deliberate trade rather than an
 *   oversight. It is the door from SVG back into HTML — but mermaid's default
 *   `htmlLabels` renders every node's label through one, so removing it
 *   removes the text of the diagram. Inside one, only HTML text formatting
 *   survives (`LABEL_TAGS`); anything else is replaced by its text.
 * - **Every `on*` attribute goes**, whatever its case, and so does every
 *   attribute that sends a request or opens a window of its own (`ping`,
 *   `rel`, `target`, …): a middle click on a link is not a `click`, so the
 *   block's own handler never sees it.
 * - **The diagram's id is the caller's**, never the markup's: `<style>` keeps
 *   only rules scoped to it (`#<id> …`, the form mermaid writes), so a diagram
 *   cannot restyle the app around it, nor claim an id of the app's (`root`)
 *   to do so. Nothing in it — or in any attribute — may fetch: `url(…)` other
 *   than a same-document `url(#…)`, `src(…)`, `@import`, `image(…)`,
 *   `image-set(…)` or a backslash escape that could spell one.
 * - **References**: a link (`<a>`) keeps `http(s):` and `#` targets, an
 *   `<image>` `data:image/…` (plus `http(s):` when the preview was opened with
 *   `--net`, docs/SECURITY-WIDGETS.md), and anything else a same-document `#…`.
 *
 * Returns null when the string does not parse as SVG at all, which the caller
 * shows as a render error rather than an empty box.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

/** The SVG a diagram is drawn with, by lowercased local name. */
const SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'symbol',
  'use',
  'switch',
  'style',
  'title',
  'desc',
  'a',
  'foreignobject',
  'image',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textpath',
  'marker',
  'clippath',
  'mask',
  'pattern',
  'lineargradient',
  'radialgradient',
  'stop',
  'filter',
  'feblend',
  'fecolormatrix',
  'fecomponenttransfer',
  'fecomposite',
  'feconvolvematrix',
  'fediffuselighting',
  'fedisplacementmap',
  'fedistantlight',
  'fedropshadow',
  'feflood',
  'fefunca',
  'fefuncb',
  'fefuncg',
  'fefuncr',
  'fegaussianblur',
  'femerge',
  'femergenode',
  'femorphology',
  'feoffset',
  'fepointlight',
  'fespecularlighting',
  'fespotlight',
  'fetile',
  'feturbulence',
]);

/** SVG whose words are kept and nothing else: the HTML parser builds HTML in them. */
const TEXT_ONLY_TAGS = new Set(['title', 'desc']);

/** The HTML a `<foreignObject>` label may hold: text and its formatting. */
const LABEL_TAGS = new Set(['div', 'span', 'p', 'b', 'i', 'strong', 'em', 'br', 'code', 'u', 's']);

/** Attributes allowed on SVG elements (geometry, presentation, filters, links, accessibility). */
const SVG_ATTRS = new Set([
  'id',
  'class',
  'style',
  'xmlns',
  'xmlns:xlink',
  'xml:space',
  'lang',
  'dir',
  'title',
  'role',
  'aria-label',
  'aria-labelledby',
  'aria-describedby',
  'aria-hidden',
  'aria-roledescription',
  'href',
  'xlink:href',
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'd',
  'points',
  'pathlength',
  'preserveaspectratio',
  'transform',
  'transform-origin',
  'overflow',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-miterlimit',
  'opacity',
  'color',
  'visibility',
  'display',
  'paint-order',
  'vector-effect',
  'shape-rendering',
  'image-rendering',
  'text-rendering',
  'color-interpolation',
  'color-interpolation-filters',
  'mix-blend-mode',
  'isolation',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'markerunits',
  'refx',
  'refy',
  'orient',
  'clip-path',
  'clip-rule',
  'clippathunits',
  'mask',
  'maskunits',
  'maskcontentunits',
  'filter',
  'filterunits',
  'primitiveunits',
  'patternunits',
  'patterncontentunits',
  'patterntransform',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'offset',
  'stop-color',
  'stop-opacity',
  'fx',
  'fy',
  'fr',
  'in',
  'in2',
  'result',
  'mode',
  'type',
  'values',
  'operator',
  'k1',
  'k2',
  'k3',
  'k4',
  'stddeviation',
  'edgemode',
  'order',
  'kernelmatrix',
  'divisor',
  'bias',
  'targetx',
  'targety',
  'preservealpha',
  'surfacescale',
  'diffuseconstant',
  'specularconstant',
  'specularexponent',
  'scale',
  'xchannelselector',
  'ychannelselector',
  'azimuth',
  'elevation',
  'flood-color',
  'flood-opacity',
  'amplitude',
  'exponent',
  'intercept',
  'slope',
  'tablevalues',
  'radius',
  'z',
  'pointsatx',
  'pointsaty',
  'pointsatz',
  'limitingconeangle',
  'basefrequency',
  'numoctaves',
  'seed',
  'stitchtiles',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'text-decoration',
  'dominant-baseline',
  'alignment-baseline',
  'baseline-shift',
  'writing-mode',
  'direction',
  'unicode-bidi',
  'textlength',
  'lengthadjust',
  'startoffset',
  'method',
  'spacing',
  'rotate',
  'side',
]);

/** Attributes allowed on HTML label elements inside `<foreignObject>`. */
const LABEL_ATTRS = new Set(['class', 'style', 'dir', 'lang', 'title', 'xmlns']);

const LINK_REF = /^(?:https?:\/\/|#)/i;
const FRAGMENT_REF = /^#/;
const IMAGE_REF = /^data:image\//i;
const NET_REF = /^https?:\/\//i;

/** CSS that would fetch something, or hide what it fetches behind an escape. */
const FETCHING_CSS = /url\(\s*['"]?\s*(?!#)|src\(|@import|image(?:-set)?\(|\\/i;

/** An unquoted `url(`, which a browser reads as one token up to its `)`. */
const URL_TOKEN = /url\(\s*[^\s'"]/iy;

/**
 * Where the token that starts at `i` ends, read as a browser reads CSS, for a
 * token a brace inside does not count in: a quoted string, or an unquoted
 * `url(…)`, which runs to its `)`. -1 for a string a line break or the end
 * cuts short, where a browser would read on differently. `i` itself
 * otherwise.
 */
function tokenEnd(css: string, i: number): number {
  const c = css[i];
  if (c === '"' || c === "'") {
    for (let j = i + 1; j < css.length; j++) {
      if (css[j] === c) return j;
      if (/[\n\r\f]/.test(css[j] ?? '')) return -1;
    }
    return -1;
  }
  URL_TOKEN.lastIndex = i;
  if (URL_TOKEN.test(css) && !/[\w-]/.test(css[i - 1] ?? '')) {
    const close = css.indexOf(')', i);
    return close === -1 ? -1 : close;
  }
  return i;
}

/**
 * Advance past one compound selector (matching `[…]` and `(…)`), returning the
 * index of its terminating `>` or whitespace, or `-1` if unbalanced or if a
 * top-level sibling combinator (`+`, `~`) appears.
 */
function compoundSelectorEnd(selector: string, start: number): number {
  let bracket = 0;
  let paren = 0;
  let i = start;
  for (; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (bracket === 0 && paren === 0) {
      if (ch === '+' || ch === '~') return -1;
      if (ch === '>' || /\s/.test(ch)) break;
    }
  }
  return bracket === 0 && paren === 0 ? i : -1;
}

/**
 * Whether `selector` stays inside `prefix` (`#id`): `#id` itself or a
 * descendant/child of `#id`, never a longer id (`#id0`) and never a sibling
 * combinator (`#id ~ x`, `#id + x`) that escapes the SVG.
 */
function isScopedSelector(selector: string, prefix: string): boolean {
  if (!selector.startsWith(prefix)) return false;
  const start = prefix.length;
  if (start < selector.length && !/[\s.:>[]/.test(selector[start])) return false;
  const end = compoundSelectorEnd(selector, start);
  if (end === -1) return false;
  const rest = selector.slice(end).trimStart();
  return !rest.startsWith('+') && !rest.startsWith('~');
}

/**
 * The rules of a mermaid `<style>` that apply inside the diagram `id` and
 * fetch nothing. At-rules (`@import`, `@font-face`, `@keyframes`) go, and so
 * does any rule with a selector that is not under `#id`, or with a nesting
 * `&`. A sheet with a comment or an escape is dropped whole, and the rules
 * are split past strings and `url(…)` as a browser splits them, so a brace
 * the browser does not see never ends a rule here.
 */
function scopedCss(css: string, id: string): string {
  if (css.includes('/*') || css.includes('\\')) return '';
  const prefix = `#${id}`;
  const kept: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const end = tokenEnd(css, i);
    if (end === -1) return '';
    if (end > i) i = end;
    else if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) {
      const rule = css.slice(start, i + 1).trim();
      start = i + 1;
      const open = rule.indexOf('{');
      const selectors = rule
        .slice(0, open)
        .split(',')
        .map((s) => s.trim());
      const body = rule.slice(open);
      const scoped =
        !rule.startsWith('@') &&
        !rule.includes('&') &&
        selectors.every((s) => isScopedSelector(s, prefix));
      if (scoped && !FETCHING_CSS.test(body) && !body.slice(1).includes('{')) kept.push(rule);
    }
  }
  return kept.join('\n');
}

/** Whether `el` may keep a reference to `value`. */
function allowedRef(el: Element, value: string, net: boolean): boolean {
  const tag = el.localName.toLowerCase();
  if (tag === 'a') return LINK_REF.test(value);
  if (tag === 'image') return IMAGE_REF.test(value) || (net && NET_REF.test(value));
  return FRAGMENT_REF.test(value);
}

export function sanitizeSvg(
  svg: string,
  options: { id: string; net?: boolean },
): SVGElement | null {
  // The HTML parser puts `<svg>` in the SVG namespace as foreign content, so
  // the element that comes out is a real SVGElement and imports as one.
  const parsed = new DOMParser().parseFromString(svg, 'text/html');
  const root = parsed.body.querySelector('svg');
  if (!root) return null;
  const net = options.net === true;

  const cleanAttributes = (el: Element, inLabel: boolean) => {
    const allowed = inLabel ? LABEL_ATTRS : SVG_ATTRS;
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim();
      if (!allowed.has(name) || FETCHING_CSS.test(value)) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'xlink:href') && !allowedRef(el, value, net)) {
        el.removeAttribute(attr.name);
      }
    }
  };

  const walk = (el: Element, inLabel: boolean) => {
    cleanAttributes(el, inLabel);
    for (const child of Array.from(el.children)) {
      const tag = child.localName.toLowerCase();
      if (tag === 'style') {
        cleanAttributes(child, false);
        child.textContent = scopedCss(child.textContent ?? '', options.id);
      } else if (inLabel) {
        if (child.namespaceURI === HTML_NS && LABEL_TAGS.has(tag)) walk(child, true);
        else child.replaceWith(parsed.createTextNode(child.textContent ?? ''));
      } else if (child.namespaceURI !== SVG_NS || !SVG_TAGS.has(tag)) {
        child.remove();
      } else if (TEXT_ONLY_TAGS.has(tag)) {
        cleanAttributes(child, false);
        child.replaceChildren(child.textContent ?? '');
      } else {
        walk(child, tag === 'foreignobject');
      }
    }
  };
  root.setAttribute('id', options.id);
  walk(root, false);

  return root as unknown as SVGElement;
}
