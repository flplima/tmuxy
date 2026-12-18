/**
 * A Ctrl chord is the chord of the key's place when the layout types no Latin
 * letter there: a Russian, Greek or Hebrew layout reports its own letter as
 * `key` (`с` on the C key), and Caps Lock reports a capital with no Shift.
 * A Latin layout's own letters, and a key with no Latin letter on any layout,
 * keep the character they type.
 */

import { describe, expect, it } from 'vitest';
import { pid } from '../../../test/wire';
import { sendCommands, spawnKeyboardActor } from './keyboardHarness';

type Events = Array<{ type: string; [k: string]: unknown }>;

/**
 * What an actor of its own told its parent for one keydown, and whether it
 * kept the browser's default. The actor is stopped after it, so the next
 * press is answered by its own actor alone.
 */
function press(init: KeyboardEventInit) {
  const { actor, events, set } = spawnKeyboardActor(pid('%3'));
  set({
    keybindings: { prefix_key: 'C-b', tables: {}, prefix_bindings: [], root_bindings: [] },
  });
  events.length = 0;
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  window.dispatchEvent(event);
  actor.stop();
  return { events, defaultPrevented: event.defaultPrevented };
}

const told = (events: Events) => events.map((e) => JSON.stringify(e));

describe('keyboardActor: a Ctrl chord on a layout with no Latin letters', () => {
  it('Russian Ctrl+C does what a Latin Ctrl+C does', () => {
    const latin = press({ key: 'c', code: 'KeyC', ctrlKey: true });
    const russian = press({ key: 'с', code: 'KeyC', ctrlKey: true });
    expect(latin.events.map((e) => e.type)).toContain('COPY_SELECTION');
    expect(told(russian.events)).toEqual(told(latin.events));
  });

  it('Russian Ctrl+B arms the prefix', () => {
    const { events } = press({ key: 'и', code: 'KeyB', ctrlKey: true });
    expect(events.filter((e) => e.type === 'PREFIX_MODE_CHANGE')).toEqual([
      { type: 'PREFIX_MODE_CHANGE', active: true, repeatOnly: null },
    ]);
    expect(sendCommands(events)).toEqual([]);
  });

  it('Russian Ctrl+V is left to the browser, whose paste event types the clipboard', () => {
    const { events, defaultPrevented } = press({ key: 'м', code: 'KeyV', ctrlKey: true });
    expect(defaultPrevented).toBe(false);
    expect(sendCommands(events)).toEqual([]);
  });

  it('Russian Ctrl+Shift+K opens the palette', () => {
    const { events } = press({ key: 'Л', code: 'KeyK', ctrlKey: true, shiftKey: true });
    expect(events.filter((e) => e.type === 'TOGGLE_PALETTE')).toHaveLength(1);
    expect(sendCommands(events)).toEqual([]);
  });

  it('an unbound Russian Ctrl+letter reaches the pane as the Latin chord', () => {
    const { events } = press({ key: 'ф', code: 'KeyA', ctrlKey: true });
    expect(sendCommands(events)).toEqual(['send-keys -t %3 C-a']);
  });
});

describe('keyboardActor: Caps Lock does not change a Ctrl chord', () => {
  it('Ctrl+V with Caps Lock on is left to the browser', () => {
    const { events, defaultPrevented } = press({ key: 'V', code: 'KeyV', ctrlKey: true });
    expect(defaultPrevented).toBe(false);
    expect(sendCommands(events)).toEqual([]);
  });

  it('Ctrl+C with Caps Lock on does what Ctrl+C does', () => {
    const plain = press({ key: 'c', code: 'KeyC', ctrlKey: true });
    const capsLock = press({ key: 'C', code: 'KeyC', ctrlKey: true });
    expect(told(capsLock.events)).toEqual(told(plain.events));
  });
});

describe('keyboardActor: a Ctrl chord a Latin layout types is its own', () => {
  it.each([
    ['US Ctrl+A', { key: 'a', code: 'KeyA' }, 'C-a'],
    ['AZERTY Ctrl+A (the Q key)', { key: 'a', code: 'KeyQ' }, 'C-a'],
    ['AZERTY Ctrl+Q (the A key)', { key: 'q', code: 'KeyA' }, 'C-q'],
    ['German Ctrl+ö', { key: 'ö', code: 'Semicolon' }, 'C-ö'],
  ])('%s is sent as %s', (_name, key, sent) => {
    const { events } = press({ ...key, ctrlKey: true });
    expect(sendCommands(events)).toEqual([`send-keys -t %3 ${sent}`]);
  });

  it('a character typed with AltGr stays text', () => {
    const { events } = press({
      key: 'ą',
      code: 'KeyA',
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    } as KeyboardEventInit);
    expect(sendCommands(events)).toEqual(["send-keys -t %3 -l -- 'ą'"]);
  });

  it('Alt alone on a Russian layout keeps the letter it types', () => {
    const { events } = press({ key: 'ф', code: 'KeyA', altKey: true });
    expect(sendCommands(events)).toEqual(["send-keys -t %3 -l -- 'ф'"]);
  });
});
