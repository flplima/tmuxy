import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { PreviewWidget } from '../PreviewWidget';
import type { PreviewSource } from '../previewSource';
import { pid } from '../../../../test/wire';

const seen: Array<{ data: string | null }> = [];
let source: PreviewSource;

vi.mock('../HtmlPreview', () => ({
  HtmlPreview: (props: { data: string | null }) => {
    seen.push({ data: props.data });
    return <div data-testid="page">{props.data}</div>;
  },
}));
vi.mock('../previewSource', () => ({ usePreviewSource: () => source }));
vi.mock('../previewTheme', () => ({ usePaneTheme: () => null, usePreviewTheme: () => null }));
vi.mock('../../useSwallowedTyping', () => ({ useSwallowedTyping: () => undefined }));
vi.mock('../../../../machines/appHooks', () => ({
  useAppSend: () => () => undefined,
  useAppSelector: () => false,
}));
vi.mock('../../../../machines/selectors/keyboard', () => ({
  selectPaneHoldsKeyboard: () => false,
}));
vi.mock('../../../../infra/logFailure', () => ({ logFailure: vi.fn() }));

/** A promise settled by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const page = (text = document.body.textContent) => text;
const lines = (rev: string, data: string) => [
  '__FILE__:a.html',
  `__REV__:${rev}`,
  `__DATA__:${data}`,
];

describe('the preview widget with a data file', () => {
  let reads: Array<ReturnType<typeof deferred<string>>>;
  beforeEach(() => {
    seen.length = 0;
    reads = [];
    source = {
      readDocument: () =>
        Promise.resolve({ kind: 'html', name: 'a.html', text: '<p>', net: false }),
      readResource: () => Promise.reject(new Error('none')),
      readData: () => {
        const read = deferred<string>();
        reads.push(read);
        return read.promise;
      },
      readMethods: () => Promise.resolve([]),
      callMethod: () => Promise.resolve(),
      stagePage: () => Promise.resolve('about:blank'),
    };
  });
  afterEach(cleanup);

  const widget = (data: string) => <PreviewWidget paneId={pid('%3')} lines={lines('1', data)} />;

  it('composes nothing until the first read has answered', async () => {
    const view = render(widget('fp1'));
    await flush();
    expect(reads).toHaveLength(1);
    expect(seen).toEqual([]);
    expect(page()).toContain('Loading');
    await act(async () => reads[0].resolve('{"n":1}'));
    expect(seen[seen.length - 1]).toEqual({ data: '{"n":1}' });
    view.unmount();
  });

  it('composes without data once the first read has failed', async () => {
    render(widget('fp1'));
    await flush();
    await act(async () => reads[0].reject(new Error('over 1 MiB')));
    expect(seen[seen.length - 1]).toEqual({ data: null });
    expect(document.querySelector('.preview-error-banner')).toBeNull();
  });

  it('asks nothing while there is no file, and never takes the page down for one that appears', async () => {
    const view = render(widget('missing'));
    await flush();
    expect(reads).toHaveLength(0);
    expect(seen[seen.length - 1]).toEqual({ data: null });
    view.rerender(widget('fp2'));
    await flush();
    expect(reads).toHaveLength(1);
    // The page stays up while the first read is on its way.
    expect(document.querySelector('[data-testid="page"]')).not.toBeNull();
    await act(async () => reads[0].resolve('{"n":2}'));
    expect(seen[seen.length - 1]).toEqual({ data: '{"n":2}' });
  });

  it('keeps the page and its last value when a later read fails, with no banner', async () => {
    const view = render(widget('fp1'));
    await flush();
    await act(async () => reads[0].resolve('{"n":1}'));
    view.rerender(widget('fp2'));
    await flush();
    await act(async () => reads[1].reject(new Error('broken')));
    expect(seen[seen.length - 1]).toEqual({ data: '{"n":1}' });
    expect(document.querySelector('[data-testid="page"]')).not.toBeNull();
    expect(document.querySelector('.preview-error-banner')).toBeNull();
    // The file goes: still the last value.
    view.rerender(widget('missing'));
    await flush();
    expect(seen[seen.length - 1]).toEqual({ data: '{"n":1}' });
  });

  it('gives the latest read, dropping one that answers late', async () => {
    const view = render(widget('fp1'));
    await flush();
    await act(async () => reads[0].resolve('{"n":1}'));
    view.rerender(widget('fp2'));
    view.rerender(widget('fp3'));
    await flush();
    await act(async () => reads[2].resolve('{"n":3}'));
    await act(async () => reads[1].resolve('{"n":2}'));
    expect(seen[seen.length - 1]).toEqual({ data: '{"n":3}' });
  });
});
