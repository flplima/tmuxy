import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { usePreviewMethods } from '../usePreviewMethods';
import type { PreviewSource } from '../previewSource';
import type { PageMethod, PreviewDocument } from '../../../../domain/preview';
import { logFailure } from '../../../../infra/logFailure';
import { pid } from '../../../../test/wire';

const send = vi.fn();
vi.mock('../../../../machines/appHooks', () => ({ useAppSend: () => send }));
vi.mock('../../../../infra/logFailure', () => ({ logFailure: vi.fn() }));

const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const reset: PageMethod = { name: 'reset', title: 'Reset board', args: [] };
const html: PreviewDocument = { kind: 'html', name: 'a.html', text: '<p>', net: false };
const markdown: PreviewDocument = { kind: 'markdown', name: 'a.md', text: '# a', net: false };

/** A source whose methods are `read`'s answer. */
const sourceOf = (read: () => Promise<readonly PageMethod[]>) =>
  ({ readMethods: read }) as unknown as PreviewSource;

describe("a preview pane's methods, for the menu and the palette", () => {
  beforeEach(() => send.mockClear());
  afterEach(cleanup);

  const shown = (source: PreviewSource, doc: PreviewDocument | null) =>
    renderHook(
      (props: { doc: PreviewDocument | null }) => usePreviewMethods(pid('%3'), source, props.doc),
      { initialProps: { doc } },
    );

  it("hands a page's methods to the app, by pane", async () => {
    shown(
      sourceOf(() => Promise.resolve([reset])),
      html,
    );
    await flush();
    expect(send.mock.calls).toEqual([
      [{ type: 'SET_PREVIEW_METHODS', paneId: pid('%3'), methods: [reset] }],
    ]);
  });

  it('reads nothing and says nothing while there is no document yet', async () => {
    const read = vi.fn(() => Promise.resolve([reset]));
    shown(sourceOf(read), null);
    await flush();
    expect(read).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('clears them when the pane goes on to show a document that is not a page', async () => {
    const read = vi.fn(() => Promise.resolve([reset]));
    const view = shown(sourceOf(read), html);
    await flush();
    send.mockClear();
    view.rerender({ doc: markdown });
    await flush();
    expect(send.mock.calls).toEqual([
      [{ type: 'SET_PREVIEW_METHODS', paneId: pid('%3'), methods: [] }],
    ]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps what was held when the read fails, and reports it', async () => {
    shown(
      sourceOf(() => Promise.reject(new Error('no such pane'))),
      html,
    );
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(logFailure).toHaveBeenCalledWith('preview methods', expect.any(Error));
  });
});
