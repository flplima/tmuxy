import { describe, expect, it, vi } from 'vitest';
import { GUEST_IDLE_MS, IdleWatch } from '../guestIdle';

describe("the guest's idleness", () => {
  it('comes once the guest sat halted long enough by its own clock, and is told once', () => {
    const onIdle = vi.fn();
    const watch = new IdleWatch(onIdle);
    for (let ms = 0; ms < GUEST_IDLE_MS - 4; ms += 4) watch.slice(4);
    expect(onIdle).not.toHaveBeenCalled();
    watch.slice(4);
    watch.slice(4);
    watch.slice(GUEST_IDLE_MS);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('never comes while the guest works, however long that takes, with short halts between', () => {
    const onIdle = vi.fn();
    const watch = new IdleWatch(onIdle);
    for (let i = 0; i < 10_000; i++) {
      watch.slice(GUEST_IDLE_MS / 4);
      watch.slice(0);
    }
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('starts over at whatever the guest prints or is sent, and can come again after it', () => {
    const onIdle = vi.fn();
    const watch = new IdleWatch(onIdle);
    watch.slice(GUEST_IDLE_MS - 1);
    watch.active();
    watch.slice(GUEST_IDLE_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    watch.slice(1);
    watch.active();
    watch.slice(GUEST_IDLE_MS);
    expect(onIdle).toHaveBeenCalledTimes(2);
  });
});
