/**
 * The one channel between a framed page and the app.
 *
 * A page runs in a sandboxed frame with an opaque origin: it cannot reach the
 * app's DOM, storage or API, and the app cannot reach into it. What the
 * preview still needs across that line travels as `postMessage`, sent by a
 * small script put at the top of the page (`bridgeScript`):
 *
 * - **scroll** — where the page is scrolled to, so the page drawn again after
 *   the file changes opens at the same place;
 * - **title** — the page's `<title>`, for the frame's accessible name;
 * - **key** — a Ctrl or Alt chord pressed in the page. The page has the
 *   keyboard while the user is in it, so without this Ctrl+C would never
 *   reach the widget (it quits the preview) and the prefix would never reach
 *   the app. A copy with something to copy stays the page's (`pageChord`);
 * - **open** — a link the user followed, handed to the system browser;
 * - **press** — the user pressed in the page: what gives it the keyboard and
 *   selects its pane, since a page can focus itself (`usePageFocusGuard`);
 * - **emit** — a value the page handed to `window.tmuxy.emit`, as one line of
 *   JSON, which the app types into the preview's own pane (`{"emit":…}`).
 *
 * - **keep** — a value the page handed to `window.tmuxy.keep`, as one line of
 *   JSON, which the app holds for the pane (`previewViewBridge`);
 * - **call** — a method's name and arguments the page handed to
 *   `window.tmuxy.call`, which the app has the host run (`previewCallBridge`).
 *
 * And two messages the other way, from the app into a page: the page's data
 * file, for `tmuxy.data` and `tmuxy.onData` (`previewDataBridge`), and the
 * value last kept, for `tmuxy.view`.
 *
 * The page is not trusted, and anything can post a message, so the app reads
 * each one through `readBridgeMessage` and acts on a key only when it is
 * plausible the user pressed it (see `HtmlPreview`).
 */

import { asciiJson } from '../../../domain/textEscapes';
import { installData, scriptLiteral } from './previewDataBridge';
import { installView, KEEP_MAX_BYTES, KEEP_RATE } from './previewViewBridge';
import { CALL_MAX_BYTES, CALL_NAME_MAX, CALL_RATE, installCall } from './previewCallBridge';

export type BridgeMessage =
  | { type: 'scroll'; x: number; y: number }
  | { type: 'title'; title: string }
  | {
      type: 'key';
      key: string;
      code: string;
      ctrlKey: boolean;
      altKey: boolean;
      shiftKey: boolean;
    }
  | { type: 'open'; url: string }
  | { type: 'press' }
  | { type: 'emit'; json: string }
  | { type: 'keep'; json: string }
  | { type: 'call'; method: string; json: string };

/** The longest line a `tmuxy.emit` value may travel as, in bytes (ASCII). */
export const EMIT_MAX_BYTES = 16 * 1024;

/** How often a page may emit: a burst, then so many a second; the rest are dropped. */
export const EMIT_RATE = { burst: 20, perSecond: 10 } as const;

/**
 * The line `value` travels as: its JSON, every character outside printable
 * ASCII escaped (`ascii`, `asciiJson`), at most `maxBytes` long. Throws a
 * `TypeError` for a value JSON cannot hold (`undefined`, a function, a cycle,
 * a BigInt) and a `RangeError` for one too long.
 *
 * The bridge runs it in the page, so a page learns at once that an emit was
 * refused; the app runs it again on what arrives, since the page's realm is
 * the page's to tamper with. In the page it is handed to `bridge` by
 * `bridgeScript`, so it may use nothing outside itself.
 */
export function emitLine(
  value: unknown,
  stringify: (value: unknown) => string | undefined,
  ascii: (json: string) => string,
  maxBytes: number,
  name = 'tmuxy.emit',
): string {
  let json: string | undefined;
  try {
    json = stringify(value);
  } catch {
    json = undefined;
  }
  if (typeof json !== 'string') {
    throw new TypeError(`${name}: the value cannot be written as JSON`);
  }
  const line = ascii(json);
  if (line.length > maxBytes) {
    throw new RangeError(`${name}: the value is over ${maxBytes} bytes as JSON`);
  }
  return line;
}

/**
 * A budget of `burst` emits, refilled at `perSecond`: each call takes one,
 * true, or finds none left, false. Also run in the page, by the bridge.
 */
export function emitBudget(burst: number, perSecond: number, now: () => number): () => boolean {
  let tokens = burst;
  let last = now();
  return () => {
    const t = now();
    tokens = Math.min(burst, tokens + ((t - last) / 1000) * perSecond);
    last = t;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

/** What the bridge runs in the page besides itself, each standalone. */
interface PageHelpers {
  chordOf: typeof pageChord;
  lineOf: typeof emitLine;
  ascii: typeof asciiJson;
  budgetOf: typeof emitBudget;
  emitIn: typeof installEmit;
  targetsIn: typeof installTargets;
  pressIn: typeof installPress;
  dataIn: typeof installData;
  viewIn: typeof installView;
  callIn: typeof installCall;
}

/** How long and how often an emit may be: `EMIT_MAX_BYTES`, `EMIT_RATE`. */
interface EmitLimits {
  maxBytes: number;
  burst: number;
  perSecond: number;
  /** The same for `tmuxy.keep`, a budget of its own. */
  keep: { maxBytes: number; burst: number; perSecond: number };
  /** The same for `tmuxy.call`, a budget of its own. */
  call: { maxBytes: number; nameMax: number; burst: number; perSecond: number };
}

/**
 * `window.tmuxy.emit(value)` in the page: true once handed to the app (by
 * `post`), false when the page emits faster than the app takes (dropped, not
 * queued); throws for a value that is not JSON, or too long. The global is
 * replaceable, like any the page may want for itself: the bridge keeps its
 * own copy. `extra` holds the rest of the global (`data`, `onData`). Run by the bridge before the page's scripts, so what it takes
 * (`JSON.stringify`, the clock) is the browser's; standalone.
 */
function installEmit(
  post: (message: unknown) => void,
  limits: EmitLimits,
  helpers: Pick<PageHelpers, 'lineOf' | 'ascii' | 'budgetOf'>,
  extra: object,
): void {
  const { lineOf, ascii, budgetOf } = helpers;
  const stringify = JSON.stringify.bind(JSON);
  const take = budgetOf(limits.burst, limits.perSecond, performance.now.bind(performance));
  const emit = (value: unknown) => {
    const json = lineOf(value, stringify, ascii, limits.maxBytes);
    if (!take()) return false;
    post({ type: 'emit', json });
    return true;
  };
  Object.defineProperty(window, 'tmuxy', {
    value: Object.freeze(
      Object.defineProperties({ emit }, Object.getOwnPropertyDescriptors(extra)),
    ),
    configurable: true,
    writable: true,
  });
}

/**
 * What one composed page's bridge signs its messages with, and where it sends
 * them.
 *
 * `token` is fresh per composition, so a page's own scripts (which run after
 * the bridge has removed its `<script>`) cannot sign a message of their own.
 * `targetOrigin` is the app's origin: a page opened with `--net` may frame
 * its own URL, and the bridge in that inner copy posts to its parent — the
 * outer page — so it is told to deliver only to the app, never to the page
 * (whose sandboxed origin is opaque). It is `*` only where the app's origin
 * is not an http(s) one (the desktop app's own scheme), which a page's
 * `frame-src` cannot name, so no inner copy can be framed there.
 *
 * `dataToken` is the second one, for data messages into the page alone (see
 * `previewDataBridge`): a page that learns it can only send data to itself.
 */
export interface BridgeChannel {
  token: string;
  targetOrigin: string;
  dataToken: string;
}

const randomToken = () => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

export function newBridgeChannel(): BridgeChannel {
  const token = randomToken();
  const dataToken = randomToken();
  const { protocol, origin } = window.location;
  const targetOrigin = protocol === 'http:' || protocol === 'https:' ? origin : '*';
  return { token, targetOrigin, dataToken };
}

/**
 * What the bridge does with a Ctrl or Alt chord pressed in the page, given
 * whether the page has something to copy (selected text, or the cursor in a
 * field): `native` leaves the browser's own copy (Ctrl+C) to the browser,
 * `copy` copies for the terminal's (Ctrl+Shift+C), which the browser does not
 * know, and `post` hands the chord to the app. With nothing to copy, Ctrl+C
 * is the app's, and quits the preview.
 *
 * It runs inside the page, handed to `bridge` by `bridgeScript`, so it may
 * use nothing outside itself.
 */
export function pageChord(
  key: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  somethingToCopy: boolean,
): 'native' | 'copy' | 'post' {
  if (!somethingToCopy || !key.ctrlKey || key.altKey || key.key.toLowerCase() !== 'c') {
    return 'post';
  }
  return key.shiftKey ? 'copy' : 'native';
}

/**
 * What the bridge asks of an event's target. A page may replace
 * `Element.prototype.closest` and the link's `href`, to hand the click handler
 * a link it made up: the originals are kept, and a target that is not a real
 * element or link throws and is ignored.
 */
function installTargets() {
  const closestOf = Function.prototype.call.bind(Element.prototype.closest) as (
    el: unknown,
    selector: string,
  ) => Element | null;
  const hrefOf = Function.prototype.call.bind(
    Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'href')!.get!,
  ) as (el: unknown) => string;
  const attrOf = Function.prototype.call.bind(Element.prototype.getAttribute) as (
    el: unknown,
    name: string,
  ) => string | null;
  const attempt = <T>(fn: () => T, otherwise: T): T => {
    try {
      return fn();
    } catch {
      return otherwise;
    }
  };
  const inField = (target: EventTarget | null) =>
    attempt(
      () =>
        !!closestOf(target, 'input, textarea, [contenteditable]:not([contenteditable="false"])'),
      false,
    );
  /** The link `target` is in, unless it only moves within the page. */
  const linkUrl = (target: EventTarget | null) =>
    attempt(() => {
      const link = closestOf(target, 'a[href]');
      if (!link || (attrOf(link, 'href') ?? '').startsWith('#')) return null;
      return hrefOf(link);
    }, null);
  return { inField, linkUrl };
}

/**
 * Says when the user presses in the page. A finger that scrolls presses too:
 * only its tap, which is a mouse press, counts. Run by the bridge; standalone.
 */
function installPress(
  listen: typeof window.addEventListener,
  post: (message: unknown) => void,
): void {
  const onPress = (e: Event) => {
    if (e.isTrusted && (e as PointerEvent).pointerType !== 'touch') post({ type: 'press' });
  };
  listen('pointerdown', onPress, true);
  listen('mousedown', onPress, true);
}

/** The script's body: a function of where to scroll to once the page loads. */
function bridge(
  start: { x: number; y: number },
  channel: BridgeChannel,
  limits: EmitLimits,
  helpers: PageHelpers,
  data: string | null,
  view: string | null,
) {
  // Remove our own <script> element and take what we call before any page
  // script runs, so the page can neither read the token from the DOM nor
  // replace the functions we post and listen with. `isTrusted` needs no
  // capture: it is an unforgeable own property of every event.
  document.currentScript?.remove();
  const { chordOf, pressIn, targetsIn, emitIn, dataIn, viewIn, callIn } = helpers;
  const { token, targetOrigin, dataToken } = channel;
  const postToParent = parent.postMessage.bind(parent);
  const addWin = window.addEventListener.bind(window);
  const addDoc = document.addEventListener.bind(document);
  const selection = window.getSelection.bind(window);
  const execCommand = document.execCommand.bind(document);
  const { inField, linkUrl } = targetsIn();
  const post = (message: unknown) => postToParent({ tmuxyPreview: message, token }, targetOrigin);
  const tmuxyData = dataIn(data, dataToken, addWin);
  const tmuxyView = viewIn(view, dataToken, addWin, post, limits.keep, helpers, tmuxyData);
  emitIn(post, limits, helpers, callIn(post, limits.call, helpers, tmuxyView));
  const restore = () => window.scrollTo(start.x, start.y);
  addDoc('DOMContentLoaded', restore);
  addWin('load', () => {
    restore();
    post({ type: 'title', title: document.title });
  });
  let pending = false;
  addWin(
    'scroll',
    () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        post({ type: 'scroll', x: window.scrollX, y: window.scrollY });
      });
    },
    { passive: true },
  );
  pressIn(addWin, post);
  addWin(
    'keydown',
    (e) => {
      if (!e.isTrusted) return;
      if (!(e.ctrlKey || e.altKey) || e.metaKey) return;
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
      const chord = chordOf(e, inField(e.target) || selection()?.isCollapsed === false);
      e.preventDefault();
      e.stopImmediatePropagation();
      if (chord === 'native' || chord === 'copy') {
        execCommand('copy');
        return;
      }
      post({
        type: 'key',
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
      });
    },
    true,
  );
  addDoc(
    'click',
    (e) => {
      if (!e.isTrusted) return;
      const url = linkUrl(e.target);
      if (url === null) return;
      e.preventDefault();
      post({ type: 'open', url });
    },
    true,
  );
}

/**
 * The `<script>` that runs `bridge`, first in the page, scrolled to `start`,
 * with `data` (the data file's JSON text, if any) as `tmuxy.data`
 * and `view` (the value last kept, JSON text) as `tmuxy.view`.
 */
export function bridgeScript(
  start: { x: number; y: number },
  channel: BridgeChannel,
  data: string | null,
  view: string | null = null,
): string {
  const limits = {
    maxBytes: EMIT_MAX_BYTES,
    ...EMIT_RATE,
    keep: { maxBytes: KEEP_MAX_BYTES, ...KEEP_RATE },
    call: { maxBytes: CALL_MAX_BYTES, nameMax: CALL_NAME_MAX, ...CALL_RATE },
  };
  const helpers = `{chordOf:${pageChord.toString()},lineOf:${emitLine.toString()},ascii:${asciiJson.toString()},budgetOf:${emitBudget.toString()},emitIn:${installEmit.toString()},targetsIn:${installTargets.toString()},pressIn:${installPress.toString()},dataIn:${installData.toString()},viewIn:${installView.toString()},callIn:${installCall.toString()}}`;
  return `(${bridge.toString()})(${JSON.stringify(start)},${JSON.stringify(channel)},${JSON.stringify(limits)},${helpers},${data === null ? 'null' : scriptLiteral(data)},${view === null ? 'null' : scriptLiteral(view)});`;
}

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta']);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const short = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** A message the page's bridge signed with `token`, if it is one; null otherwise. */
export function readBridgeMessage(data: unknown, token: string): BridgeMessage | null {
  if (typeof data !== 'object' || data === null || !('tmuxyPreview' in data)) return null;
  if ((data as { token?: unknown }).token !== token) return null;
  const m = (data as { tmuxyPreview: unknown }).tmuxyPreview;
  if (typeof m !== 'object' || m === null) return null;
  const message = m as Record<string, unknown>;
  switch (message.type) {
    case 'scroll':
      return isFiniteNumber(message.x) && isFiniteNumber(message.y)
        ? { type: 'scroll', x: message.x, y: message.y }
        : null;
    case 'title':
      return short(message.title, 300) ? { type: 'title', title: message.title } : null;
    case 'key': {
      const { key, code, ctrlKey, altKey, shiftKey } = message;
      if (!short(key, 24) || !short(code, 32)) return null;
      if (typeof ctrlKey !== 'boolean' || typeof altKey !== 'boolean') return null;
      if (!ctrlKey && !altKey) return null;
      if (MODIFIERS.has(key)) return null;
      // Ctrl/Cmd+Enter answers the questions waiting in the tab; a page
      // never gets to press it on the user's behalf, named or by its code.
      if (key === 'Enter' || code === 'Enter') return null;
      return { type: 'key', key, code, ctrlKey, altKey, shiftKey: shiftKey === true };
    }
    case 'press':
      return { type: 'press' };
    case 'open':
      return short(message.url, 4096) ? { type: 'open', url: message.url } : null;
    case 'emit':
    case 'keep': {
      const json = readLine(
        message.json,
        message.type === 'emit' ? EMIT_MAX_BYTES : KEEP_MAX_BYTES,
      );
      return json === null ? null : { type: message.type, json };
    }
    case 'call': {
      if (!short(message.method, CALL_NAME_MAX) || message.method.length < 1) return null;
      const json = readLine(message.json, CALL_MAX_BYTES);
      return json === null ? null : { type: 'call', method: message.method, json };
    }
    default:
      return null;
  }
}

/**
 * A line the page emitted, kept or called with, as the app will hold it, or
 * null: what arrives must parse as JSON, and is written out again here — one
 * line of printable ASCII, within the limit — whatever the page's realm did
 * to the bridge's copy.
 */
function readLine(json: unknown, maxBytes: number): string | null {
  if (!short(json, maxBytes)) return null;
  try {
    return emitLine(JSON.parse(json), JSON.stringify, asciiJson, maxBytes);
  } catch {
    return null;
  }
}
