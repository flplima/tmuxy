/**
 * What a page asks of its plugin: `tmuxy.call`.
 *
 * `call(name, args)` hands the app a method's name and its arguments (one JSON
 * object; left out means `{}`), which the app passes on to the host to run
 * (`call_page_method`). The page gets no answer: a method changes the page's
 * data file, and the page sees that through `tmuxy.onData`.
 *
 * A call has a budget of its own, apart from emit's and keep's, and the app
 * holds the same budget again. The server checks the rest: that the pane
 * still shows that plugin's page, the method, its arguments, and how many
 * calls are in flight.
 */

import type { ViewHelpers } from './previewViewBridge';

/** The longest arguments `tmuxy.call` takes, as JSON in bytes (ASCII). */
export const CALL_MAX_BYTES = 16 * 1024;

/** The longest method name, in characters. */
export const CALL_NAME_MAX = 40;

/** How often a page may call: a burst, then so many a second; the rest are dropped. */
export const CALL_RATE = { burst: 10, perSecond: 5 } as const;

/** What `installCall` runs besides itself, handed in by the bridge: the helpers `installView` takes, less its own. */
export type CallHelpers = Pick<ViewHelpers, 'lineOf' | 'ascii' | 'budgetOf'>;

/**
 * The part of the page's `tmuxy` global that calls: `call(name, args)`, true
 * once handed to the app (by `post`), false when the page calls faster than
 * the budget (dropped); a `TypeError` for a name that is not a string of 1 to
 * `limits.nameMax` characters or arguments JSON cannot hold, a `RangeError`
 * for arguments over `limits.maxBytes`.
 *
 * `extra` holds the rest of the global, which is carried over. Run by the
 * bridge before the page's scripts, so what it takes is the browser's;
 * standalone.
 */
export function installCall(
  post: (message: unknown) => void,
  limits: { maxBytes: number; nameMax: number; burst: number; perSecond: number },
  helpers: CallHelpers,
  extra: object,
): object {
  const stringify = JSON.stringify.bind(JSON);
  const take = helpers.budgetOf(limits.burst, limits.perSecond, performance.now.bind(performance));
  const call = (name: unknown, args?: unknown) => {
    if (typeof name !== 'string' || name.length < 1 || name.length > limits.nameMax) {
      throw new TypeError(
        `tmuxy.call: the name must be a string of 1 to ${limits.nameMax} characters`,
      );
    }
    const json = helpers.lineOf(
      args === undefined ? {} : args,
      stringify,
      helpers.ascii,
      limits.maxBytes,
      'tmuxy.call',
    );
    if (!take()) return false;
    post({ type: 'call', method: name, json });
    return true;
  };
  return Object.defineProperties({ call }, Object.getOwnPropertyDescriptors(extra));
}
