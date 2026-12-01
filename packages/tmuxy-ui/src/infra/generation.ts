/**
 * Guards for a continuation that lands after the world has moved on: an
 * answer to a request a newer one replaced, a timer its owner no longer
 * wants. bin/ci/bare-timers.mjs holds the bare timers under machines/ and
 * infra/ to a count that only goes down.
 */

/**
 * Which run of some repeated work is the latest. Take a token before the
 * first `await`, and check it after every one, before touching shared state.
 */
export class Generation {
  private latest = 0;

  /** Start a run, outdating every earlier one. */
  next(): number {
    return ++this.latest;
  }

  /** Whether no run has started, and nothing was invalidated, since `token`. */
  isCurrent(token: number): boolean {
    return token === this.latest;
  }

  /** Outdate every run, starting none: for a teardown. */
  invalidate(): void {
    this.latest++;
  }
}

const pending = new WeakMap<object, ReturnType<typeof setTimeout>>();

/** Drop what is scheduled under `key`, if anything still is. */
export function cancelScheduled(key: object): void {
  clearTimeout(pending.get(key));
  pending.delete(key);
}

/**
 * Run `fn` in `ms`, as the only thing scheduled under `key`: a later call
 * replaces it. The key is an object its owner holds (`{}` per instance), so
 * two instances never cancel each other, and the owner's teardown passes it
 * to `cancelScheduled`.
 */
export function scheduleOnce(key: object, ms: number, fn: () => void): void {
  cancelScheduled(key);
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key);
      fn();
    }, ms),
  );
}
