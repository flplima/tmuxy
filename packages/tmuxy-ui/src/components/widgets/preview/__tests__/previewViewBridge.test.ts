import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeScript } from '../previewBridge';
import { KEEP_MAX_BYTES, KEEP_RATE, viewMessage } from '../previewViewBridge';
import { EMIT_RATE, readBridgeMessage } from '../previewBridge';

const TOKEN = 'a1b2c3';
const DATA_TOKEN = 'd4e5f6';
const channel = { token: TOKEN, targetOrigin: window.location.origin, dataToken: DATA_TOKEN };

type Tmuxy = { view: unknown; keep(value: unknown): boolean; emit(value: unknown): boolean };
const tmuxy = () => (window as unknown as { tmuxy: Tmuxy }).tmuxy;

/** jsdom gives a posted message no `source`: the browser's getter, as a test stand-in. */
let source: unknown;
const descriptor = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source');
const dataGetter = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');

/** A message as the browser delivers one: trusted, from `from`. */
async function deliver(data: unknown, from: unknown = window) {
  source = from;
  window.postMessage(data, '*');
  await new Promise((resolve) => setTimeout(resolve, 5));
}

/** The bridge's script as a page runs it, whose parent is this window. */
function run(view: string | null) {
  vi.stubGlobal('parent', window);
  document.execCommand ??= () => false;
  (0, eval)(bridgeScript({ x: 0, y: 0 }, channel, null, view));
}

/** The messages the page's bridge has posted to its parent (this window), signed for the app. */
let posts: unknown[];

describe('tmuxy.keep and tmuxy.view in the page', () => {
  const added: Array<[string, EventListenerOrEventListenerObject, unknown]> = [];
  const addListener = window.addEventListener.bind(window);
  beforeEach(() => {
    posts = [];
    const post = window.postMessage.bind(window);
    vi.spyOn(window, 'postMessage').mockImplementation(((message: unknown, target: unknown) => {
      if (typeof message === 'object' && message !== null && 'tmuxyPreview' in message) {
        posts.push((message as { tmuxyPreview: unknown }).tmuxyPreview);
      }
      return (post as (m: unknown, t: unknown) => void)(message, target);
    }) as never);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, options) => {
      added.push([type, fn, options]);
      addListener(type, fn, options);
    });
    Object.defineProperty(MessageEvent.prototype, 'source', {
      configurable: true,
      get: () => source,
    });
  });
  afterEach(() => {
    for (const [type, fn, options] of added.splice(0)) {
      window.removeEventListener(type, fn, options as boolean);
    }
    vi.restoreAllMocks();
    Object.defineProperty(MessageEvent.prototype, 'source', descriptor!);
    Object.defineProperty(MessageEvent.prototype, 'data', dataGetter!);
    vi.unstubAllGlobals();
  });
  const kept = () => posts.filter((m) => (m as { type: string }).type === 'keep');

  it('is a getter on the frozen global, set before the page scripts run', () => {
    run('{"tab":2}');
    expect(tmuxy().view).toEqual({ tab: 2 });
    expect(Object.isFrozen(tmuxy())).toBe(true);
    expect(Object.getOwnPropertyDescriptor(tmuxy(), 'view')?.get).toBeTypeOf('function');
    run(null);
    expect(tmuxy().view).toBeUndefined();
  });

  it('keeps a value: true, posted as one line of JSON, and view reads it parsed', () => {
    run(null);
    const value = { tab: 3, note: 'é' };
    expect(tmuxy().keep(value)).toBe(true);
    expect(kept()).toEqual([{ type: 'keep', json: '{"tab":3,"note":"\\u00e9"}' }]);
    expect(tmuxy().view).toEqual(value);
    expect(tmuxy().view).not.toBe(value);
    expect(readBridgeMessage({ tmuxyPreview: kept()[0], token: TOKEN }, TOKEN)).toEqual(kept()[0]);
  });

  it('drops a value over the limit, and view stays what it was', () => {
    run('1');
    expect(tmuxy().keep('x'.repeat(KEEP_MAX_BYTES))).toBe(false);
    expect(kept()).toEqual([]);
    expect(tmuxy().view).toBe(1);
    expect(tmuxy().keep('x'.repeat(KEEP_MAX_BYTES - 2))).toBe(true);
  });

  it('throws a TypeError for a value JSON cannot hold, and posts nothing', () => {
    run('1');
    expect(() => tmuxy().keep(undefined)).toThrow(TypeError);
    expect(() => tmuxy().keep(() => 1)).toThrow(/tmuxy\.keep/);
    expect(() => tmuxy().keep(1n)).toThrow(TypeError);
    expect(kept()).toEqual([]);
    expect(tmuxy().view).toBe(1);
  });

  it('drops a page that keeps faster than its budget, apart from its emits', () => {
    run(null);
    const loop = Array.from({ length: 100 }, (_, n) => tmuxy().keep(n));
    expect(loop.filter(Boolean).length).toBeLessThanOrEqual(KEEP_RATE.burst);
    expect(loop[loop.length - 1]).toBe(false);
    // The last value kept is the one view reads, not the last one tried.
    expect(tmuxy().view).toBe(loop.lastIndexOf(true));
    // Every emit of the burst is still there.
    const emits = Array.from({ length: EMIT_RATE.burst }, () => tmuxy().emit(1));
    expect(emits.every(Boolean)).toBe(true);
  });

  it('takes a view message from the parent with the data token, and no other', async () => {
    run('{"n":0}');
    await deliver(viewMessage('{"n":1}', DATA_TOKEN));
    expect(tmuxy().view).toEqual({ n: 1 });
    // The signing token is not the data token.
    await deliver({ tmuxyView: '{"n":2}', token: TOKEN });
    await deliver({ tmuxyView: '{"n":2}', token: 'other' });
    await deliver({ tmuxyView: '{"n":2}' });
    await deliver({ tmuxyView: 7, token: DATA_TOKEN });
    await deliver(null);
    // From another window than the parent.
    await deliver(viewMessage('{"n":2}', DATA_TOKEN), {});
    // Synthetic: not trusted.
    source = window;
    window.dispatchEvent(
      new MessageEvent('message', { data: viewMessage('{"n":2}', DATA_TOKEN), source: window }),
    );
    // Not JSON.
    await deliver(viewMessage('{"n":', DATA_TOKEN));
    expect(tmuxy().view).toEqual({ n: 1 });
    expect(kept()).toEqual([]);
  });

  it('cannot be fed by a page that replaced the prototype getters afterwards', async () => {
    run('{"n":0}');
    Object.defineProperty(MessageEvent.prototype, 'source', {
      configurable: true,
      get: () => window,
    });
    Object.defineProperty(MessageEvent.prototype, 'data', {
      configurable: true,
      get: () => viewMessage('{"n":9}', DATA_TOKEN),
    });
    await deliver({ anything: true }, {});
    window.dispatchEvent(new MessageEvent('message', { source: window }));
    expect(tmuxy().view).toEqual({ n: 0 });
  });

  it('writes the starting value into the script so that nothing in it can end the script', () => {
    const value = { text: '</script><script>window.pwned=1</script>', c: '<!--', s: '\u2028' };
    const script = bridgeScript({ x: 0, y: 0 }, channel, null, JSON.stringify(value));
    expect(script).not.toMatch(/<\/script|<!--/i);
    expect(script).not.toMatch(/[\u2028\u2029]/);
    vi.stubGlobal('parent', window);
    document.execCommand ??= () => false;
    (0, eval)(script);
    expect(tmuxy().view).toEqual(value);
  });
});
