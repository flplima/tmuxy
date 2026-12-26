import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { HtmlPreview } from '../HtmlPreview';
import type { PreviewSource } from '../previewSource';
import type { PreviewDocument } from '../../../../domain/preview';

function docOf(text: string): PreviewDocument {
  return { kind: 'html', name: 'page.html', text } as unknown as PreviewDocument;
}

/** Stages each page at a URL of its own: /1, /2, ... */
function countingSource(): PreviewSource {
  let staged = 0;
  return {
    readDocument: () => Promise.reject(new Error('not read here')),
    readResource: () => Promise.reject(new Error('no resources')),
    stagePage: () => Promise.resolve(`about:blank#${++staged}`),
  };
}

const frames = () => [...document.querySelectorAll('iframe')];
const pages = () => frames().map((f) => f.getAttribute('src')?.split('#')[1]);
const settle = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('a page previewed while its file changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function open() {
    const source = countingSource();
    const view = render(<HtmlPreview doc={docOf('<p>1')} theme={null} source={source} />);
    await settle();
    fireEvent.load(frames()[0]);
    await settle();
    const rewrite = async (text: string) => {
      view.rerender(<HtmlPreview doc={docOf(text)} theme={null} source={source} />);
      await settle();
    };
    return { rewrite };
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
});
