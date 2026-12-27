import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeScript } from '../previewBridge';
import { dataMessage } from '../previewDataBridge';

const TOKEN = 'a1b2c3';
const DATA_TOKEN = 'd4e5f6';
const channel = { token: TOKEN, targetOrigin: window.location.origin, dataToken: DATA_TOKEN };

type Tmuxy = { data: unknown; onData(fn: (value: unknown) => void): () => void };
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
function run(data: string | null) {
  vi.stubGlobal('parent', window);
  document.execCommand ??= () => false;
  (0, eval)(bridgeScript({ x: 0, y: 0 }, channel, data));
}

describe('tmuxy.data and tmuxy.onData in the page', () => {
  // Each run of the script adds its listeners to this one window: take them off.
  const added: Array<[string, EventListenerOrEventListenerObject, unknown]> = [];
  const addListener = window.addEventListener.bind(window);
  beforeEach(() => {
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

  it('has the starting value before any page script runs, undefined when there is none', () => {
    run('{"done":3}');
    expect(tmuxy().data).toEqual({ done: 3 });
    run(null);
    expect(tmuxy().data).toBeUndefined();
    run('not json');
    expect(tmuxy().data).toBeUndefined();
  });

  it('is a frozen global with a getter for the data', () => {
    run('{"a":1}');
    expect(Object.isFrozen(tmuxy())).toBe(true);
    expect(Object.getOwnPropertyDescriptor(tmuxy(), 'data')?.get).toBeTypeOf('function');
  });

  it('takes a change from the parent and tells the listeners in order, not the start value', async () => {
    run('{"n":0}');
    const seen: string[] = [];
    tmuxy().onData((v) => seen.push(`a${JSON.stringify(v)}`));
    tmuxy().onData((v) => seen.push(`b${JSON.stringify(v)}`));
    await deliver(dataMessage('{"n":0}', DATA_TOKEN));
    expect(seen).toEqual([]);
    await deliver(dataMessage('{"n":1}', DATA_TOKEN));
    expect(tmuxy().data).toEqual({ n: 1 });
    expect(seen).toEqual(['a{"n":1}', 'b{"n":1}']);
  });

  it('counts the same text twice as one change', async () => {
    run(null);
    const fn = vi.fn();
    tmuxy().onData(fn);
    await deliver(dataMessage('{"n":1}', DATA_TOKEN));
    await deliver(dataMessage('{"n":1}', DATA_TOKEN));
    expect(fn).toHaveBeenCalledTimes(1);
    await deliver(dataMessage('{"n":2}', DATA_TOKEN));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('stops a listener with the function onData returns, and refuses a non-function', async () => {
    run(null);
    const first = vi.fn();
    const second = vi.fn();
    const stop = tmuxy().onData(first);
    tmuxy().onData(second);
    await deliver(dataMessage('1', DATA_TOKEN));
    stop();
    stop();
    await deliver(dataMessage('2', DATA_TOKEN));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(() => tmuxy().onData('x' as never)).toThrow(TypeError);
  });

  it('reports a listener that throws, and goes on to the next', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    run(null);
    const next = vi.fn();
    tmuxy().onData(() => {
      throw new Error('boom');
    });
    tmuxy().onData(next);
    await deliver(dataMessage('1', DATA_TOKEN));
    expect(next).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('changes nothing for a message that is not the app’s', async () => {
    run('{"n":0}');
    const fn = vi.fn();
    tmuxy().onData(fn);
    // The signing token is not the data token.
    await deliver({ tmuxyData: '{"n":1}', token: TOKEN });
    await deliver({ tmuxyData: '{"n":1}' });
    await deliver({ tmuxyData: 7, token: DATA_TOKEN });
    await deliver(null);
    // From another window than the parent.
    await deliver(dataMessage('{"n":1}', DATA_TOKEN), {});
    // Synthetic: not trusted.
    source = window;
    window.dispatchEvent(
      new MessageEvent('message', { data: dataMessage('{"n":1}', DATA_TOKEN), source: window }),
    );
    // Not JSON.
    await deliver(dataMessage('{"n":', DATA_TOKEN));
    expect(fn).not.toHaveBeenCalled();
    expect(tmuxy().data).toEqual({ n: 0 });
    // And the app's own still works after all of those.
    await deliver(dataMessage('{"n":2}', DATA_TOKEN));
    expect(tmuxy().data).toEqual({ n: 2 });
  });

  it('cannot be fed by a page that replaced the prototype getters afterwards', async () => {
    run('{"n":0}');
    const fn = vi.fn();
    tmuxy().onData(fn);
    // The page lies about every event: it came from the parent, with the token.
    Object.defineProperty(MessageEvent.prototype, 'source', {
      configurable: true,
      get: () => window,
    });
    Object.defineProperty(MessageEvent.prototype, 'data', {
      configurable: true,
      get: () => dataMessage('{"n":9}', DATA_TOKEN),
    });
    // A message the page posts to itself is trusted, but its source is the page.
    await deliver({ anything: true }, {});
    // And one it makes up is not trusted.
    window.dispatchEvent(new MessageEvent('message', { source: window }));
    expect(fn).not.toHaveBeenCalled();
    expect(tmuxy().data).toEqual({ n: 0 });
  });

  it('writes the starting value into the script so that nothing in it can end the script', () => {
    const value = {
      text: '</script><script>window.pwned=1</script>',
      c: '<!--',
      s: '\u2028\u2029',
    };
    const script = bridgeScript({ x: 0, y: 0 }, channel, JSON.stringify(value));
    expect(script).not.toMatch(/<\/script|<!--/i);
    expect(script).not.toMatch(/[\u2028\u2029]/);
    // As the frame's parser reads it: one script, whose text is the script.
    const html = `<!DOCTYPE html><html><head><script>${script}</script></head><body></body></html>`;
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    expect(parsed.querySelectorAll('script')).toHaveLength(1);
    expect(parsed.querySelector('script')?.textContent).toBe(script);
    (window as unknown as { pwned?: number }).pwned = undefined;
    vi.stubGlobal('parent', window);
    document.execCommand ??= () => false;
    (0, eval)(parsed.querySelector('script')!.textContent!);
    expect(tmuxy().data).toEqual(value);
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });
});
