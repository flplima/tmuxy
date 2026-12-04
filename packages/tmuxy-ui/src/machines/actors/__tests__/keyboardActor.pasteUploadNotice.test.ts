import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyActorRef } from 'xstate';
import { pid } from '../../../test/wire';
import { setupImeClipboardAndFocusListeners } from '../keyboard/imeAndClipboard';
import { UPLOAD_NOTICE_DELAY_MS } from '../../constants';
import type { KeyContext } from '../../selectors/keyboard';
import { pasteFiles } from './keyboardHarness';

const UPLOADING = 'Uploading the screenshot…';

describe('keyboardActor — the notice of a slow screenshot upload', () => {
  let events: Array<{ type: string; [k: string]: unknown }>;
  let listeners: ReturnType<typeof setupImeClipboardAndFocusListeners>;
  let resolve: (path: string) => void;
  let reject: (error: Error) => void;

  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
    const keys = { enabled: true, focusPaneId: pid('%3'), sessionName: 'main' } as KeyContext;
    listeners = setupImeClipboardAndFocusListeners({
      parent: {
        send: (event: (typeof events)[number]) => events.push(event),
      } as unknown as AnyActorRef,
      keys: { get: () => keys, subscribe: () => () => {} },
      uploadImage: () =>
        new Promise((done, fail) => {
          resolve = done;
          reject = fail;
        }),
    });
  });
  afterEach(() => {
    listeners.cleanup();
    vi.useRealTimers();
  });

  const paste = (count = 1) =>
    pasteFiles(
      Array.from(
        { length: count },
        () => new File(['png'], 'screenshot.png', { type: 'image/png' }),
      ),
    );
  const notices = () =>
    events.filter((e) => e.type === 'NOTIFY' || e.type === 'WITHDRAW_NOTIFICATION');
  const uploading = { type: 'NOTIFY', text: UPLOADING, kind: 'info', sticky: true };
  const withdrawn = { type: 'WITHDRAW_NOTIFICATION', text: UPLOADING };

  it('says nothing of an upload that finishes before the delay', async () => {
    paste();
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS - 1);
    resolve('/tmp/screenshot.png');
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS);
    expect(notices()).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(['DISPATCH_OP']);
  });

  it('says once that a slower one is uploading, and takes it down when the path is pasted', async () => {
    paste();
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS * 10);
    expect(notices()).toEqual([uploading]);
    resolve('/tmp/screenshot.png');
    await vi.advanceTimersByTimeAsync(0);
    expect(events.map((e) => e.type)).toEqual(['NOTIFY', 'DISPATCH_OP', 'WITHDRAW_NOTIFICATION']);
  });

  it('ends with the error notice when a slow upload fails', async () => {
    paste();
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS);
    reject(new Error('The screenshot is too large.'));
    await vi.advanceTimersByTimeAsync(0);
    expect(notices()).toEqual([
      uploading,
      { type: 'NOTIFY', text: 'The screenshot is too large.' },
      withdrawn,
    ]);
  });

  it('says how many images a batch is uploading, until the last one is in', async () => {
    paste(2);
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS);
    resolve('/tmp/one.png');
    await vi.advanceTimersByTimeAsync(0);
    const batch = 'Uploading 2 images…';
    expect(notices()).toEqual([{ ...uploading, text: batch }]);
    resolve('/tmp/two.png');
    await vi.advanceTimersByTimeAsync(0);
    expect(notices()).toEqual([
      { ...uploading, text: batch },
      { ...withdrawn, text: batch },
    ]);
  });

  it('says nothing once the listeners are gone', async () => {
    paste();
    listeners.cleanup();
    await vi.advanceTimersByTimeAsync(UPLOAD_NOTICE_DELAY_MS);
    expect(notices()).toEqual([]);
  });
});
