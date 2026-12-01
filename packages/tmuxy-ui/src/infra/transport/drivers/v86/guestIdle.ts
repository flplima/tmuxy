/**
 * Whether the guest has gone idle: nothing left to do with what it was last
 * sent. A start types a line and waits for its answer; how long that takes
 * is the guest's business (a restored shell finishes the command it was in,
 * prints its prompt, then runs the typed line and starts a tmux client, all
 * on an emulated CPU that a loaded host slows down), so the wait is not timed
 * on the page's clock. The guest says it is done by halting: a guest still
 * working runs slice after slice, and one with nothing to do halts until its
 * next timer, slice after slice. Only time it spends halted counts, so a
 * starved host or a stopped CPU never makes a working guest look idle.
 */

/** How long the guest has to sit halted, by its own clock, with nothing
 *  printed and nothing sent to it, to be idle. A guest at work never halts
 *  for long: what it waits on (the UART, a process it started) wakes it at
 *  once. */
export const GUEST_IDLE_MS = 1000;

export class IdleWatch {
  private haltedMs = 0;
  private told = false;

  /** `onIdle` is called once per stretch of idleness. */
  constructor(private readonly onIdle: () => void) {}

  /** The guest did something (ran a whole slice, printed a byte) or was sent
   *  something: whatever idleness came before is over. */
  active(): void {
    this.haltedMs = 0;
    this.told = false;
  }

  /** v86 ended a slice and waits `ms` before the next: 0 while the guest is
   *  busy, the time to its next timer while it is halted. */
  slice(ms: number): void {
    if (ms <= 0) return this.active();
    if (this.told) return;
    this.haltedMs += ms;
    if (this.haltedMs < GUEST_IDLE_MS) return;
    this.told = true;
    this.onIdle();
  }
}
