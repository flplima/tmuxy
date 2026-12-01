/**
 * The two ways a web or desktop test waits: until something holds
 * (`waitUntil`), or until a reading stops changing (`settled`). Both fail
 * saying what was awaited and what was there instead.
 *
 * The lint rule `tmuxy/no-unsettled-expect` sends `expect(await read())` here.
 */

const { isDeepStrictEqual } = require('util');
const { WAIT_SCALE, waitBudget } = require('./config');

/** The gap between looks. Not scaled: only the deadline is. */
const POLL_MS = 100;

function shown(value) {
  if (value === undefined) return 'undefined';
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

async function failure(what, last, saw, deadline, budget, why = '') {
  const named = typeof what === 'function' ? await what() : what;
  const seen = saw ? await saw() : shown(last);
  const scaled = budget === deadline ? '' : `, ${deadline}ms x${WAIT_SCALE}`;
  return new Error(`waited for ${named}${why}, last saw ${seen} (${budget}ms${scaled})`);
}

const pause = () => new Promise((resolve) => setTimeout(resolve, POLL_MS));

/**
 * Poll `pred` until it returns something truthy, and return that.
 *
 * @param {() => unknown} pred - Falsy means "not yet": asked again until the deadline
 * @param {object} [options]
 * @param {string | (() => string | Promise<string>)} [options.what] - What is awaited
 * @param {() => unknown} [options.saw] - What is there instead; without it the
 *   failure shows what `pred` last returned
 * @param {number} [options.deadline] - Milliseconds on the machine the number was
 *   chosen on; restated for this one by `waitBudget`
 */
async function waitUntil(pred, { what = 'condition', saw, deadline = 10000 } = {}) {
  const budget = waitBudget(deadline);
  const end = Date.now() + budget;
  let last;
  while (Date.now() < end) {
    last = await pred();
    if (last) return last;
    await pause();
  }
  throw await failure(what, last, saw, deadline, budget);
}

/**
 * Read until the reading has been the same for `stableFor` ms, and return it.
 *
 * For a check with no event to name: that something stays as it is. A reading
 * that is still the old one holds still too, so a change that is expected is
 * waited for by name, with `waitUntil`.
 *
 * @template T
 * @param {() => T | Promise<T>} read
 * @param {object} [options]
 * @param {string} [options.what] - What is read
 * @param {number} [options.stableFor] - Not scaled
 * @param {number} [options.deadline] - Scaled by `waitBudget`
 * @returns {Promise<T>}
 */
async function settled(read, { what = 'a reading', stableFor = 300, deadline = 10000 } = {}) {
  const budget = Math.max(waitBudget(deadline), stableFor + POLL_MS);
  const end = Date.now() + budget;
  let last = await read();
  let since = Date.now();
  while (Date.now() < end) {
    await pause();
    const next = await read();
    if (!isDeepStrictEqual(next, last)) since = Date.now();
    last = next;
    if (Date.now() - since >= stableFor) return last;
  }
  const why = ` to hold still for ${stableFor}ms`;
  throw await failure(what, last, undefined, deadline, budget, why);
}

module.exports = { waitUntil, settled };
