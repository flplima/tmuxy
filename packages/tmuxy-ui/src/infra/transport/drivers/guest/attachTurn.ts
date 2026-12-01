/**
 * One wait of a guest's start (`GuestEngine.start`): for an answer to what it
 * just sent, for as long as the guest works on it. The page's clock has no
 * say: the machine ends the wait when its guest goes idle without answering
 * (`v86/guestIdle.ts`), or when the machine itself is gone.
 */

/**
 * How many times the guest may go idle on what a start sent it (the attach
 * line, or the core's attach) before the start gives up: a line the shell
 * dropped right after a restore is sent again, a guest that leaves every one
 * of them unanswered will not attach.
 */
export const ATTACH_IDLES = 3;

/** How a wait ended: answered, the guest idle, the machine gone. */
export type Turn = 'answered' | 'idle' | 'gone';

export class AttachTurn {
  private end: ((turn: Turn) => void) | null = null;

  /** Arm the wait for `answered`, before what it waits on is sent. */
  wait(answered: Promise<void>): Promise<Turn> {
    const ended = new Promise<Turn>((resolve) => (this.end = resolve));
    return Promise.race([answered.then((): Turn => 'answered'), ended]);
  }

  /** End the wait in progress, if any. */
  finish(turn: 'idle' | 'gone'): void {
    const end = this.end;
    this.end = null;
    end?.(turn);
  }

  clear(): void {
    this.end = null;
  }
}

/** Why a start that never heard the control client failed. */
export function attachFailure(turn: Turn, idles: number): Error {
  return new Error(
    turn === 'gone'
      ? 'the guest machine stopped before its tmux answered the attach'
      : `the guest's tmux did not answer the attach: the guest went idle ${idles} times without a control client`,
  );
}
