import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { HtmlPreview } from '../HtmlPreview';
import type { PreviewSource } from '../previewSource';
import type { PreviewDocument } from '../../../../domain/preview';

function docOf(text: string): PreviewDocument {
  return { kind: 'html', name: 'page.html', text } as unknown as PreviewDocument;
}

/** The text of each page staged. */
const pagesComposed: string[] = [];

/** Stages each page at a URL of its own: /1, /2, ... */
function countingSource(composed: string[] = pagesComposed): PreviewSource {
  let staged = 0;
  return {
    readDocument: () => Promise.reject(new Error('not read here')),
    readResource: () => Promise.reject(new Error('no resources')),
    readData: () => Promise.reject(new Error('not read here')),
    stagePage: (html) => {
      composed.push(html);
      return Promise.resolve(`about:blank#${++staged}`);
    },
  };
}

const frames = () => [...document.querySelectorAll('iframe')];
const pages = () => frames().map((f) => f.getAttribute('src')?.split('#')[1]);
const settle = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('a page previewed while its file changes', () => {
  beforeEach(() => {
    pagesComposed.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function open() {
    const source = countingSource();
    let doc = docOf('<p>1');
    let data: string | null = null;
    const ui = () => <HtmlPreview doc={doc} theme={null} source={source} data={data} />;
    const view = render(ui());
    await settle();
    fireEvent.load(frames()[0]);
    await settle();
    const rewrite = async (text: string) => {
      doc = docOf(text);
      view.rerender(ui());
      await settle();
    };
    const setData = async (next: string | null) => {
      data = next;
      view.rerender(ui());
      await settle();
    };
    return { rewrite, setData };
  }

  it('keeps the old page over the new one until that is loaded, in the frame it loaded in', async () => {
    const { rewrite } = await open();
    expect(pages()).toEqual(['1']);

    await rewrite('<p>2');
    expect(pages()).toEqual(['2', '1']);
    const next = frames()[0];

    fireEvent.load(next);
    await settle();
    expect(pages()).toEqual(['2']);
    expect(frames()[0]).toBe(next);
  });

  it('drops a page rewritten before it loaded, and never the one on screen', async () => {
    const { rewrite } = await open();
    await rewrite('<p>2');
    await rewrite('<p>3');
    expect(pages()).toEqual(['3', '1']);
  });

  it('shows a page that is still loading after a second', async () => {
    const { rewrite } = await open();
    await rewrite('<p>2');
    await settle(1000);
    expect(pages()).toEqual(['2']);
  });

  it('keeps the keyboard in the page', async () => {
    const { rewrite } = await open();
    frames()[0].focus();
    await rewrite('<p>2');
    fireEvent.load(frames()[0]);
    await settle();
    expect(document.activeElement).toBe(frames()[0]);
  });

  /** Every message posted to a frame, by the frame. */
  const watch = (frame: HTMLIFrameElement) => {
    const spy = vi.spyOn(frame.contentWindow!, 'postMessage');
    return () => spy.mock.calls.map(([message]) => message as { tmuxyData: string; token: string });
  };

  it('posts a change of data to the frame, and makes no new frame', async () => {
    const { setData } = await open();
    const frame = frames()[0];
    const posted = watch(frame);
    await setData('{"n":1}');
    await setData('{"n":2}');
    expect(posted().map((m) => m.tmuxyData)).toEqual(['{"n":1}', '{"n":2}']);
    expect(pages()).toEqual(['1']);
    expect(frames()[0]).toBe(frame);
    expect(pagesComposed).toHaveLength(1);
    // What travels into the page is the page's data token, never the one its
    // bridge signs with.
    const channel = /\{"token":"(\w+)","targetOrigin":"[^"]*","dataToken":"(\w+)"\}/.exec(
      pagesComposed[0],
    );
    expect(channel).not.toBeNull();
    const [, signing, dataToken] = channel!;
    expect(signing).not.toBe(dataToken);
    for (const message of posted()) {
      expect(message.token).toBe(dataToken);
      expect(JSON.stringify(message)).not.toContain(signing);
    }
  });

  it('composes a page after a change with the data known then', async () => {
    const { setData, rewrite } = await open();
    await setData('{"n":7}');
    await rewrite('<p>2');
    expect(pagesComposed[1]).toContain('{\\"n\\":7}');
    expect(pagesComposed[0]).not.toContain('{\\"n\\":7}');
  });

  it('gives both frames the data while a new one loads under the old one', async () => {
    const { setData, rewrite } = await open();
    await rewrite('<p>2');
    expect(pages()).toEqual(['2', '1']);
    const posted = frames().map(watch);
    await setData('{"n":3}');
    for (const frame of posted) expect(frame().map((m) => m.tmuxyData)).toEqual(['{"n":3}']);
    expect(pages()).toEqual(['2', '1']);
  });

  it('sends the current data to a frame when it loads', async () => {
    const { setData, rewrite } = await open();
    await setData('{"n":4}');
    await rewrite('<p>2');
    const next = frames()[0];
    const posted = watch(next);
    fireEvent.load(next);
    await settle();
    expect(posted().map((m) => m.tmuxyData)).toEqual(['{"n":4}']);
  });

  it('sends nothing for a page with no data', async () => {
    await open();
    const posted = watch(frames()[0]);
    fireEvent.load(frames()[0]);
    await settle();
    expect(posted()).toEqual([]);
  });
});
