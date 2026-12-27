/**
 * What a page gets from its data file: `tmuxy.data` and `tmuxy.onData`.
 *
 * The app reads the file (`read_preview_data`) and posts its JSON text into
 * each frame it holds, as `{ tmuxyData, token }` (`dataMessage`). The bridge
 * in the page (`installData`) takes only a message that is plausibly the
 * app's: a trusted event, from the window's parent, carrying the page's
 * `dataToken`. That token is not the one the bridge signs its own messages
 * with, and the bridge never sends either into the page: a page script can
 * listen for messages too, and a page that learned the signing token could
 * sign `open` and `key` messages as the bridge. With `dataToken` it can only
 * send data to itself.
 */

/** The message the app posts into a frame with the page's new data. */
export function dataMessage(json: string, dataToken: string) {
  return { tmuxyData: json, token: dataToken };
}

/**
 * The text of a string literal for `text`, safe as the body of a `<script>`
 * element: `<` (so neither `</script` nor `<!--` can appear) and the two line
 * separators, which end a line in older script grammars, are written as escapes.
 */
export function scriptLiteral(text: string): string {
  return JSON.stringify(text)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * The part of the page's `tmuxy` global that carries data: `data`, a getter
 * for the value parsed from the file's JSON (`undefined` until there is one),
 * and `onData(fn)`, which calls `fn(value)` on each change after the one the
 * page started with, and returns a function that stops it. The same text
 * twice is one change; text that is not JSON is dropped; a listener that
 * throws is reported and the rest still run.
 *
 * Run by the bridge before the page's scripts, so what it takes (the parent,
 * `JSON.parse`, the `MessageEvent` getters, `console.error`) is the browser's,
 * not a page's replacement; standalone.
 */
export function installData(
  initial: string | null,
  dataToken: string,
  listen: (type: 'message', fn: (e: MessageEvent) => void, capture: boolean) => void,
): object {
  const g = {
    parent: window.parent,
    parse: JSON.parse.bind(JSON),
    sourceOf: Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source')!.get!,
    dataOf: Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!.get!,
    report: console.error.bind(console),
  };
  let text: string | null = null;
  let value: unknown;
  const listeners: Array<(value: unknown) => void> = [];
  const accept = (json: string): boolean => {
    if (json === text) return false;
    let next: unknown;
    try {
      next = g.parse(json);
    } catch {
      return false;
    }
    text = json;
    value = next;
    return true;
  };
  if (initial !== null) accept(initial);
  listen(
    'message',
    (e) => {
      if (!e.isTrusted || g.sourceOf.call(e) !== g.parent) return;
      const message = g.dataOf.call(e) as { token?: unknown; tmuxyData?: unknown } | null;
      if (typeof message !== 'object' || message === null) return;
      if (message.token !== dataToken || typeof message.tmuxyData !== 'string') return;
      e.stopImmediatePropagation();
      if (!accept(message.tmuxyData)) return;
      for (const fn of listeners.slice()) {
        try {
          fn(value);
        } catch (error) {
          g.report(error);
        }
      }
    },
    true,
  );
  const onData = (fn: (value: unknown) => void) => {
    if (typeof fn !== 'function')
      throw new TypeError('tmuxy.onData: the listener is not a function');
    listeners.push(fn);
    return () => {
      const at = listeners.indexOf(fn);
      if (at >= 0) listeners.splice(at, 1);
    };
  };
  return Object.defineProperties(
    { onData },
    { data: { get: () => value, enumerable: true } },
  ) as object;
}
