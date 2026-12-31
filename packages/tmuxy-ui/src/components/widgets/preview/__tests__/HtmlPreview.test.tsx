import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { HtmlPreview } from '../HtmlPreview';
import type { PreviewSource } from '../previewSource';
import { KEEP_RATE } from '../previewViewBridge';
import type { PreviewDocument, PreviewView } from '../../../../domain/preview';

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
    readMethods: () => Promise.resolve([]),
    callMethod: () => Promise.resolve(),
    stagePage: (html) => {
      composed.push(html);
      return Promise.resolve(`about:blank#${++staged}`);
    },
  };
}

const frames = () => [
  ...document.querySelectorAll<HTMLIFrameElement>('iframe:not([data-retired])'),
];
const retiredFrames = () => [
  ...document.querySelectorAll<HTMLIFrameElement>('iframe[data-retired]'),
];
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
    const ui = () => <HtmlPreview active doc={doc} theme={null} source={source} data={data} />;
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

  /** The page's signing token and data token, as its bridge was composed with them. */
  const tokensOf = (page: string) => {
    const [, signing, dataToken] =
      /\{"token":"(\w+)","targetOrigin":"[^"]*","dataToken":"(\w+)"\}/.exec(page)!;
    return { signing, dataToken };
  };
  /** The page in `frame` keeps `json`, as its bridge posts it. */
  const keepFrom = async (frame: HTMLIFrameElement, page: string, json: string) => {
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: frame.contentWindow,
          data: { tmuxyPreview: { type: 'keep', json }, token: tokensOf(page).signing },
        }),
      );
    });
  };
  const views = (frame: HTMLIFrameElement) => vi.spyOn(frame.contentWindow!, 'postMessage');

  async function openWith(initial: PreviewView | null) {
    const source = countingSource();
    const onKeep = vi.fn();
    const onScroll = vi.fn();
    let doc = docOf('<p>1');
    const ui = () => (
      <HtmlPreview
        active
        doc={doc}
        theme={null}
        source={source}
        data={null}
        initial={initial}
        onKeep={onKeep}
        onScroll={onScroll}
      />
    );
    const view = render(ui());
    await settle();
    fireEvent.load(frames()[0]);
    await settle();
    const rewrite = async (text: string) => {
      doc = docOf(text);
      view.rerender(ui());
      await settle();
    };
    return { rewrite, onKeep, onScroll, view };
  }

  it('hands a keep to the handler, and composes the next page with it, with no new frame', async () => {
    const { rewrite, onKeep } = await openWith(null);
    const frame = frames()[0];
    await keepFrom(frame, pagesComposed[0], '{"tab":2}');
    expect(onKeep).toHaveBeenCalledWith('{"tab":2}');
    expect(pagesComposed).toHaveLength(1);
    expect(frames()[0]).toBe(frame);
    await rewrite('<p>2');
    expect(pagesComposed[1]).toContain('{\\"tab\\":2}');
    expect(pagesComposed[0]).not.toContain('{\\"tab\\":2}');
  });

  it('posts a keep into the other frame of a handover, never back to the sender', async () => {
    const { rewrite } = await openWith(null);
    await rewrite('<p>2');
    expect(pages()).toEqual(['2', '1']);
    const [next, old] = frames();
    const toNext = views(next);
    const toOld = views(old);
    await keepFrom(old, pagesComposed[0], '{"tab":3}');
    const { dataToken } = tokensOf(pagesComposed[1]);
    expect(toNext.mock.calls.map(([m]) => m)).toEqual([
      { tmuxyView: '{"tab":3}', token: dataToken },
    ]);
    expect(toOld).not.toHaveBeenCalled();
    expect(pagesComposed).toHaveLength(2);
  });

  it('sends a frame that loads the value kept since its page was composed', async () => {
    const { rewrite } = await openWith(null);
    await rewrite('<p>2');
    const [next, old] = frames();
    await keepFrom(old, pagesComposed[0], '5');
    const toNext = views(next);
    toNext.mockClear();
    fireEvent.load(next);
    await settle();
    expect(toNext.mock.calls.map(([m]) => (m as { tmuxyView: string }).tmuxyView)).toEqual(['5']);
  });

  it('drops a keep past its own budget', async () => {
    const { onKeep } = await openWith(null);
    for (let n = 0; n < 100; n++) await keepFrom(frames()[0], pagesComposed[0], String(n));
    expect(onKeep.mock.calls.length).toBeLessThanOrEqual(KEEP_RATE.burst);
  });

  it('starts from what it was given, and hands the scroll position over on unmount', async () => {
    const { view, onScroll } = await openWith({
      file: 'page.html',
      scroll: { x: 0, y: 300 },
      view: '{"tab":2}',
    });
    expect(pagesComposed[0]).toContain('{\\"tab\\":2}');
    expect(pagesComposed[0]).toContain('"y":300');
    expect(onScroll).not.toHaveBeenCalled();
    view.unmount();
    expect(onScroll).toHaveBeenCalledWith({ x: 0, y: 300 });
  });
});

/** A chord a page's bridge posts, signed with `token`. */
const chordMessage = (token: string, from: HTMLIFrameElement) =>
  new MessageEvent('message', {
    source: from.contentWindow,
    data: {
      tmuxyPreview: { type: 'key', key: 'b', code: 'KeyB', ctrlKey: true, altKey: false },
      token,
    },
  });
const signingToken = (page: string) => /\{"token":"(\w+)","targetOrigin"/.exec(page)![1];

describe('a chord pressed in a page as its file reloads', () => {
  beforeEach(() => {
    pagesComposed.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  async function open() {
    const source = countingSource();
    let doc = docOf('<p>1');
    const ui = () => <HtmlPreview active doc={doc} theme={null} source={source} data={null} />;
    const pane = document.createElement('div');
    pane.className = 'pane-wrapper';
    pane.tabIndex = -1;
    document.body.append(pane);
    const view = render(ui(), { container: pane.appendChild(document.createElement('div')) });
    await settle();
    fireEvent.load(frames()[0]);
    await settle();
    const replayed = vi.fn();
    pane.addEventListener('keydown', replayed);
    return {
      replayed,
      rewrite: async (text: string) => {
        doc = docOf(text);
        view.rerender(ui());
        await settle();
      },
    };
  }

  it('keeps the frame it swapped out, out of sight, and drops it a second later', async () => {
    const { rewrite } = await open();
    await rewrite('<p>2');
    fireEvent.load(frames()[0]);
    await settle();
    expect(pages()).toEqual(['2']);
    expect(retiredFrames().map((f) => f.getAttribute('src'))).toEqual(['about:blank']);
    expect(retiredFrames()[0].tabIndex).toBe(-1);
    await settle(1000);
    expect(retiredFrames()).toEqual([]);
    expect(pages()).toEqual(['2']);
  });

  it('replays it from the frame that went, the keyboard being in the one that came', async () => {
    const { rewrite, replayed } = await open();
    frames()[0].focus();
    await rewrite('<p>2');
    fireEvent.load(frames()[0]);
    await settle();
    expect(document.activeElement).toBe(frames()[0]);
    const gone = retiredFrames()[0];
    await act(async () => {
      window.dispatchEvent(chordMessage(signingToken(pagesComposed[0]), gone));
    });
    expect(replayed).toHaveBeenCalledTimes(1);
    expect(replayed.mock.calls[0][0]).toMatchObject({ key: 'b', ctrlKey: true });
  });

  it('replays nothing while the keyboard is in no frame of the preview', async () => {
    const { rewrite, replayed } = await open();
    await rewrite('<p>2');
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => {
      window.dispatchEvent(chordMessage(signingToken(pagesComposed[0]), frames()[1]));
    });
    expect(replayed).not.toHaveBeenCalled();
  });
});
