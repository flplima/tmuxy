import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { pointerTracker } from '../pointerTracker';

/** Whether a text selection may start in the page now. */
const selectionStarts = () =>
  document.body.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }));

describe('pointerTracker', () => {
  it('lets no text selection start while a drag is on, and does again once it ends', () => {
    expect(selectionStarts()).toBe(true);
    const drag = createActor(pointerTracker).start();
    expect(selectionStarts()).toBe(false);
    drag.stop();
    expect(selectionStarts()).toBe(true);
  });
});
