/**
 * A local page, in a sandboxed frame.
 *
 * The page is composed (`composePage`), staged with the backend, and loaded
 * from the URL that serves it under its own policy (`stagePreview`). The frame
 * is `sandbox="allow-scripts"` and nothing more: the page runs in an opaque
 * origin, cannot open windows, submit forms or navigate the app, and reaches
 * the app only through the bridge's messages (`previewBridge.ts`).
 *
 * Each composition is a new URL and a frame of its own, opened at the scroll
 * position the bridge last reported, so a change to the file redraws the page
 * where the reader was. A frame is blank from the moment it navigates until its
 * page paints, so the new one loads under the old one, which goes once the new
 * page is drawn: a page rewritten every second does not blink.
 *
 * What the page hands to `tmuxy.emit` goes to `onEmit`, at most as often as
 * `EMIT_RATE` allows: past that an emit is dropped, here as in the bridge.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { composePage } from './previewPage';
import {
  EMIT_RATE,
  emitBudget,
  newBridgeChannel,
  readBridgeMessage,
  type BridgeMessage,
} from './previewBridge';
import { markReplayedPreviewKey } from '../../../infra/dom/replayedKeys';
import { useKeyedRequest } from './useKeyedRequest';
import type { PreviewSource } from './previewSource';
import type { PreviewTheme } from './previewTheme';
import type { PreviewDocument } from '../../../domain/preview';
import { openExternalUrl, safeHref } from '../../../infra/openUrl';
import { WidgetMessage } from '../WidgetFrame';

/** A link the page followed, opened in the system browser when it leaves tmuxy. */
function openLink(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  // A relative link resolves against the page's own URL, which is tmuxy's: it
  // names another local file, which a preview does not open.
  if (parsed.origin === window.location.origin) return;
  const safe = safeHref(parsed.href);
  if (safe) openExternalUrl(safe);
}

/**
 * A chord pressed in the page, replayed to the app as if pressed outside it.
 *
 * Only while the user is in this page: a page that posts keys on its own has
 * no focus to post them from. And then the keyboard moves to the pane, so the
 * next key the user types reaches the app directly — the second key of a
 * prefix binding, say — and the page cannot follow one replayed key with
 * another. The key is dispatched on the pane, where the keyboard now is, so
 * it travels the path a real one does: the window's capture listeners, down
 * to the pane, and back up to the keyboard actor's.
 */
function replayKey(frame: HTMLIFrameElement, key: Extract<BridgeMessage, { type: 'key' }>) {
  if (document.activeElement !== frame) return;
  const pane = frame.closest<HTMLElement>('.pane-wrapper');
  if (!pane) return;
  pane.focus({ preventScroll: true });
  pane.dispatchEvent(
    markReplayedPreviewKey(
      new KeyboardEvent('keydown', {
        key: key.key,
        code: key.code,
        ctrlKey: key.ctrlKey,
        altKey: key.altKey,
        shiftKey: key.shiftKey,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
}

/** A stable key per object, for asking again when a new document arrives. */
const keys = new WeakMap<object, number>();
let nextKey = 0;
function keyOf(value: object): number {
  let key = keys.get(value);
  if (key === undefined) {
    key = ++nextKey;
    keys.set(value, key);
  }
  return key;
}

/** A composed page: where its frame loads it from, and what its bridge signs with. */
interface StagedPage {
  url: string;
  token: string;
}

/** How long a page may take to load before it is shown as far as it got. */
const LOAD_DEADLINE_MS = 1000;

/**
 * The frames to draw for `latest`, the new page first: it lies under the page
 * on screen until `onLoad` says it is loaded, or the deadline passes.
 */
function useFrameHandover(latest: StagedPage | null, frames: Map<string, HTMLIFrameElement>) {
  const [shown, setShown] = useState<StagedPage | null>(null);
  const latestRef = useRef(latest);
  latestRef.current = latest;
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const show = useCallback(
    (page: StagedPage) => {
      if (latestRef.current !== page || shownRef.current === page) return;
      // The keyboard stays in the page when the frame that had it goes.
      const old = shownRef.current && frames.get(shownRef.current.token);
      if (old && document.activeElement === old) frames.get(page.token)?.focus();
      setShown(page);
    },
    [frames],
  );
  /** Two animation frames on, the loaded page has been painted. */
  const onLoad = useCallback(
    (page: StagedPage) => requestAnimationFrame(() => requestAnimationFrame(() => show(page))),
    [show],
  );
  useEffect(() => {
    if (!latest) return;
    const timer = setTimeout(() => show(latest), LOAD_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [latest, show]);

  const pages = latest && shown && shown !== latest ? [latest, shown] : latest ? [latest] : [];
  return { pages, onLoad };
}

export function HtmlPreview({
  doc,
  theme,
  source,
  onEmit,
}: {
  doc: PreviewDocument;
  /** Null when opened with `--no-theme`. */
  theme: PreviewTheme | null;
  source: PreviewSource;
  /** A value the page emitted, as one line of JSON. */
  onEmit?: (json: string) => void;
}) {
  /** The frames on the page, by their page's token. */
  const framesRef = useRef(new Map<string, HTMLIFrameElement>());
  const onEmitRef = useRef(onEmit);
  onEmitRef.current = onEmit;
  const scrollRef = useRef({ x: 0, y: 0 });
  const [title, setTitle] = useState('');
  const page = useKeyedRequest(`${keyOf(doc)}:${theme ? keyOf(theme) : 0}`, async () => {
    const channel = newBridgeChannel();
    const url = await source.stagePage(
      await composePage(doc.text, source.readResource, {
        theme,
        scroll: scrollRef.current,
        channel,
      }),
    );
    return { url, token: channel.token };
  });
  const { pages, onLoad } = useFrameHandover(page.value, framesRef.current);

  useEffect(() => {
    const takeEmit = emitBudget(EMIT_RATE.burst, EMIT_RATE.perSecond, () => performance.now());
    const onMessage = (e: MessageEvent) => {
      if (!e.source) return;
      const sender = [...framesRef.current].find(([, f]) => f.contentWindow === e.source);
      if (!sender) return;
      const [token, frame] = sender;
      const message = readBridgeMessage(e.data, token);
      if (!message) return;
      switch (message.type) {
        case 'scroll':
          scrollRef.current = { x: message.x, y: message.y };
          frame.dataset.scrollY = String(Math.round(message.y));
          return;
        case 'title':
          setTitle(message.title);
          return;
        case 'open':
          openLink(message.url);
          return;
        case 'key':
          replayKey(frame, message);
          return;
        case 'emit':
          if (takeEmit()) onEmitRef.current?.(message.json);
          return;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!page.value) {
    return <WidgetMessage>{page.error ?? 'Loading...'}</WidgetMessage>;
  }
  return pages.map((staged) => (
    <iframe
      key={staged.token}
      ref={(frame) => {
        if (frame) framesRef.current.set(staged.token, frame);
        else framesRef.current.delete(staged.token);
      }}
      className="preview-frame"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      title={title || doc.name}
      src={staged.url}
      onLoad={() => onLoad(staged)}
    />
  ));
}
