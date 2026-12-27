import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeScript, EMIT_RATE } from '../previewBridge';
import { CALL_MAX_BYTES, CALL_NAME_MAX, CALL_RATE } from '../previewCallBridge';
import { KEEP_RATE } from '../previewViewBridge';

const TOKEN = 'a1b2c3';
const channel = { token: TOKEN, targetOrigin: window.location.origin, dataToken: 'd4e5f6' };

type Tmuxy = {
  call(name: unknown, args?: unknown): boolean;
  emit(value: unknown): boolean;
  keep(value: unknown): boolean;
  view: unknown;
};
const tmuxy = () => (window as unknown as { tmuxy: Tmuxy }).tmuxy;

/** The messages the page's bridge has posted to its parent (this window). */
let posts: Array<{ type: string; method?: string; json?: string }>;

describe('tmuxy.call in the page', () => {
  const added: Array<[string, EventListenerOrEventListenerObject, unknown]> = [];
  const addListener = window.addEventListener.bind(window);
  beforeEach(() => {
    posts = [];
    vi.stubGlobal('parent', window);
    document.execCommand ??= () => false;
    vi.spyOn(window, 'postMessage').mockImplementation(((message: unknown) => {
      if (typeof message === 'object' && message !== null && 'tmuxyPreview' in message) {
        posts.push((message as { tmuxyPreview: (typeof posts)[number] }).tmuxyPreview);
      }
    }) as never);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, options) => {
      added.push([type, fn, options]);
      addListener(type, fn, options);
    });
    (0, eval)(bridgeScript({ x: 0, y: 0 }, channel, null));
  });
  afterEach(() => {
    for (const [type, fn, options] of added.splice(0)) {
      window.removeEventListener(type, fn, options as boolean);
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const called = () => posts.filter((m) => m.type === 'call');

  it('hands the app the name and the arguments as one line of JSON, and returns true', () => {
    expect(tmuxy().call('rename', { name: 'é' })).toBe(true);
    expect(called()).toEqual([{ type: 'call', method: 'rename', json: '{"name":"\\u00e9"}' }]);
  });

  it('takes no arguments to mean an empty object', () => {
    expect(tmuxy().call('reset')).toBe(true);
    expect(called()).toEqual([{ type: 'call', method: 'reset', json: '{}' }]);
  });

  it('throws a TypeError for a name that is not 1 to 40 characters of a string', () => {
    for (const name of [undefined, 7, '', 'x'.repeat(CALL_NAME_MAX + 1), {}]) {
      expect(() => tmuxy().call(name)).toThrow(TypeError);
    }
    expect(() => tmuxy().call('x'.repeat(CALL_NAME_MAX))).not.toThrow();
    expect(called().length).toBe(1);
  });

  it('throws a TypeError for arguments JSON cannot hold, and posts nothing', () => {
    expect(() => tmuxy().call('a', () => 1)).toThrow(/tmuxy\.call/);
    expect(() => tmuxy().call('a', 1n)).toThrow(TypeError);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => tmuxy().call('a', cycle)).toThrow(TypeError);
    expect(called()).toEqual([]);
  });

  it('throws a RangeError for arguments over 16 KiB, and takes the limit itself', () => {
    expect(() => tmuxy().call('a', { text: 'x'.repeat(CALL_MAX_BYTES) })).toThrow(RangeError);
    expect(tmuxy().call('a', { text: 'x'.repeat(CALL_MAX_BYTES - 11) })).toBe(true);
    expect(called().length).toBe(1);
  });

  it('returns false once the page calls faster than its budget, apart from emit and keep', () => {
    const loop = Array.from({ length: 100 }, () => tmuxy().call('a', {}));
    expect(loop.filter(Boolean).length).toBeLessThanOrEqual(CALL_RATE.burst + 1);
    expect(loop[loop.length - 1]).toBe(false);
    expect(called().length).toBe(loop.filter(Boolean).length);
    // Emit and keep each still have the whole of theirs.
    expect(Array.from({ length: EMIT_RATE.burst }, () => tmuxy().emit(1)).every(Boolean)).toBe(
      true,
    );
    expect(Array.from({ length: KEEP_RATE.burst }, () => tmuxy().keep(1)).every(Boolean)).toBe(
      true,
    );
  });

  it('does not use up the call budget when emit and keep are used up', () => {
    for (let n = 0; n < 100; n++) {
      tmuxy().emit(n);
      tmuxy().keep(n);
    }
    expect(tmuxy().call('a', {})).toBe(true);
  });

  it('is on the frozen global beside view, emit and keep', () => {
    expect(Object.isFrozen(tmuxy())).toBe(true);
    expect(tmuxy().view).toBeUndefined();
    expect(tmuxy().call).toBeTypeOf('function');
  });
});
