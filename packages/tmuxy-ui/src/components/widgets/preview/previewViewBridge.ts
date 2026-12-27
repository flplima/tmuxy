/**
 * What a page keeps for itself: `tmuxy.keep` and `tmuxy.view`.
 *
 * `keep(value)` hands the app one JSON value (as one line, the way an emit
 * travels) that it holds for the pane, per client and in memory only. The app
 * bakes it into the next page it composes for the pane, so after a reload, or
 * after the page comes back from a tab, a group member or a zoom, `tmuxy.view`
 * reads as what was last kept. While two frames exist (a new page loads under
 * the old one) the app also posts each kept value into the other frames
 * (`viewMessage`), so the new page does not start from an older one.
 *
 * A keep has a budget of its own, apart from emit's: a page that keeps on
 * every scroll must not use up its emits.
 */

/** The longest value `tmuxy.keep` takes, as JSON in bytes (ASCII). */
export const KEEP_MAX_BYTES = 16 * 1024;

/** How often a page may keep: a burst, then so many a second; the rest are dropped. */
export const KEEP_RATE = { burst: 20, perSecond: 10 } as const;

/** The message the app posts into a frame with the value kept so far. */
export function viewMessage(json: string, dataToken: string) {
  return { tmuxyView: json, token: dataToken };
}

/** What `installView` runs besides itself, handed in by the bridge. */
export interface ViewHelpers {
  /** `emitLine` of previewBridge. */
  lineOf: (
    value: unknown,
    stringify: (value: unknown) => string | undefined,
    ascii: (json: string) => string,
    maxBytes: number,
    name?: string,
  ) => string;
  /** `asciiJson` of domain/textEscapes. */
  ascii: (json: string) => string;
  /** `emitBudget` of previewBridge. */
  budgetOf: (burst: number, perSecond: number, now: () => number) => () => boolean;
}

/**
 * The part of the page's `tmuxy` global that keeps: `keep(value)`, true once
 * handed to the app (by `post`), false when the value is over `maxBytes` as
 * JSON or the page keeps faster than the budget (dropped, and `view` is
 * unchanged), a `TypeError` for a value JSON cannot hold; and `view`, a getter
 * for the value kept before, `undefined` when none. `view` starts as `initial`
 * (JSON text) and follows a view message, taken only from a trusted event,
 * from the parent, with the page's `dataToken` (the checks `installData` makes).
 *
 * `extra` holds the rest of the global (`data`, `onData`), which is carried
 * over. Run by the bridge before the page's scripts, so what it takes is the
 * browser's; standalone.
 */
export function installView(
  initial: string | null,
  dataToken: string,
  listen: (type: 'message', fn: (e: MessageEvent) => void, capture: boolean) => void,
  post: (message: unknown) => void,
  limits: { maxBytes: number; burst: number; perSecond: number },
  helpers: ViewHelpers,
  extra: object,
): object {
  const g = {
    parent: window.parent,
    parse: JSON.parse.bind(JSON),
    stringify: JSON.stringify.bind(JSON),
    sourceOf: Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source')!.get!,
    dataOf: Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!.get!,
  };
  const take = helpers.budgetOf(limits.burst, limits.perSecond, performance.now.bind(performance));
  let value: unknown;
  const set = (json: string) => {
    try {
      value = g.parse(json);
    } catch {
      // Not JSON: the value stays as it was.
    }
  };
  if (initial !== null) set(initial);
  listen(
    'message',
    (e) => {
      if (!e.isTrusted || g.sourceOf.call(e) !== g.parent) return;
      const message = g.dataOf.call(e) as { token?: unknown; tmuxyView?: unknown } | null;
      if (typeof message !== 'object' || message === null) return;
      if (message.token !== dataToken || typeof message.tmuxyView !== 'string') return;
      e.stopImmediatePropagation();
      set(message.tmuxyView);
    },
    true,
  );
  const keep = (next: unknown) => {
    let line: string;
    try {
      line = helpers.lineOf(next, g.stringify, helpers.ascii, limits.maxBytes, 'tmuxy.keep');
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
    if (!take()) return false;
    post({ type: 'keep', json: line });
    set(line);
    return true;
  };
  return Object.defineProperties(
    { keep },
    {
      ...Object.getOwnPropertyDescriptors(extra),
      view: { get: () => value, enumerable: true },
    },
  );
}
