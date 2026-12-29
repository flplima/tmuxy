import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { HtmlPreview } from '../HtmlPreview';
import { CALL_RATE } from '../previewCallBridge';
import { EMIT_RATE } from '../previewBridge';
import type { PreviewSource } from '../previewSource';
import type { PreviewDocument } from '../../../../domain/preview';

const doc = { kind: 'html', name: 'page.html', text: '<p>1' } as unknown as PreviewDocument;
const composed: string[] = [];

const source: PreviewSource = {
  readDocument: () => Promise.reject(new Error('not read here')),
  readResource: () => Promise.reject(new Error('no resources')),
  readData: () => Promise.reject(new Error('not read here')),
  readMethods: () => Promise.resolve([]),
  callMethod: () => Promise.resolve(),
  stagePage: (html) => {
    composed.push(html);
    return Promise.resolve('about:blank#1');
  },
};

const settle = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('a page that calls its plugin methods', () => {
  beforeEach(() => {
    composed.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  async function open() {
    const onCall = vi.fn();
    const onEmit = vi.fn();
    render(
      <HtmlPreview
        active
        doc={doc}
        theme={null}
        source={source}
        data={null}
        onCall={onCall}
        onEmit={onEmit}
      />,
    );
    await settle();
    const frame = document.querySelector('iframe')!;
    fireEvent.load(frame);
    await settle();
    const token = /\{"token":"(\w+)","targetOrigin"/.exec(composed[0])![1];
    const post = (message: unknown, signedWith = token, from: unknown = frame.contentWindow) =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: from as Window,
            data: { tmuxyPreview: message, token: signedWith },
          }),
        );
      });
    return { onCall, onEmit, post };
  }

  it('hands a call to onCall as the name and the arguments line', async () => {
    const { onCall, post } = await open();
    await post({ type: 'call', method: 'rename', json: '{"name":"x"}' });
    expect(onCall).toHaveBeenCalledWith('rename', '{"name":"x"}');
  });

  it('ignores a call signed with another token, from another window, or with a bad name', async () => {
    const { onCall, post } = await open();
    await post({ type: 'call', method: 'rename', json: '{}' }, 'other');
    await post({ type: 'call', method: 'rename', json: '{}' }, undefined, window);
    await post({ type: 'call', method: '', json: '{}' });
    await post({ type: 'call', method: 'a', json: 'nope' });
    expect(onCall).not.toHaveBeenCalled();
  });

  it('holds its own budget, apart from the emits', async () => {
    const { onCall, onEmit, post } = await open();
    for (let n = 0; n < 100; n++) await post({ type: 'call', method: 'a', json: '{}' });
    expect(onCall.mock.calls.length).toBeLessThanOrEqual(CALL_RATE.burst);
    expect(onCall.mock.calls.length).toBeGreaterThan(0);
    for (let n = 0; n < EMIT_RATE.burst; n++) await post({ type: 'emit', json: '1' });
    expect(onEmit.mock.calls.length).toBe(EMIT_RATE.burst);
  });
});
