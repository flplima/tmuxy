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
 * The page's data file reaches it as a message into its frame, never as a new
 * frame: the page is composed with the data known then (`tmuxy.data`), and
 * each later change is posted to every frame held, so the page keeps its own
 * state. A frame that has just loaded is sent the current data again, since
 * a message sent before the page existed is lost.
 *
 * What the page keeps (`tmuxy.keep`) goes to `onKeep` at once, is baked into
 * the next page composed, and is posted into the other frames held, never
 * back into the frame it came from: an echo that arrived late would put an
 * older value behind `tmuxy.view`. A keep never makes a frame. The live value
 * and the scroll position are refs, started from `initial` (what the app held
 * for this pane and file); the scroll position goes to `onScroll` when the
 * component unmounts, not on every scroll frame.
 *
 * What the page hands to `tmuxy.emit` goes to `onEmit`, at most as often as
 * `EMIT_RATE` allows: past that an emit is dropped, here as in the bridge.
 * A method the page asks for (`tmuxy.call`) goes to `onCall` the same way, on
 * a budget of its own (`CALL_RATE`).
 *
 * The page holds the keyboard only when the user gave it (`usePageFocusGuard`).
 * One that keeps taking it is unloaded, and a line in its place offers it back.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { composePage } from './previewPage';
import {
  EMIT_RATE,
  emitBudget,
  newBridgeChannel,
  readBridgeMessage,
  type BridgeMessage,
} from './previewBridge';
import { dataMessage } from './previewDataBridge';
import { CALL_RATE } from './previewCallBridge';
import { KEEP_RATE, viewMessage } from './previewViewBridge';
import { markReplayedPreviewKey } from '../../../infra/dom/replayedKeys';
import { useKeyedRequest } from './useKeyedRequest';
import { usePageFocusGuard, type PageFocusGuard } from './usePageFocusGuard';
import type { PreviewSource } from './previewSource';
import type { PreviewTheme } from './previewTheme';
import type { PreviewDocument, PreviewView } from '../../../domain/preview';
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
 * Only while the user is in this page (in any of its frames, `frames`): a
 * page that posts keys on its own has no focus to post them from. And then the
 * keyboard moves to the pane, so the next key the user types reaches the app
 * directly — the second key of a prefix binding, say — and the page cannot
 * follow one replayed key with another. The key is dispatched on the pane,
 * where the keyboard now is, so it travels the path a real one does: the
 * window's capture listeners, down to the pane, and back up to the keyboard
 * actor's.
 */
function replayKey(
  frame: HTMLIFrameElement,
  frames: Iterable<HTMLIFrameElement>,
  key: Extract<BridgeMessage, { type: 'key' }>,
  released: () => void,
) {
  // The keyboard may be in another frame of this preview than the one the
  // chord came from: a file that reloads as it is pressed swaps the frame.
  if (![...frames].includes(document.activeElement as HTMLIFrameElement)) return;
  const pane = frame.closest<HTMLElement>('.pane-wrapper');
  if (!pane) return;
  released();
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

/** A ref that always holds `value` as of the last render. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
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
  dataToken: string;
  /** The kept value its page was composed with. */
  view: string | null;
}

/** How long a page may take to load before it is shown as far as it got. */
const LOAD_DEADLINE_MS = 1000;

/**
 * How long the frame a new page replaced stays mounted, out of sight and
 * blank: a message it posted as it went (a chord pressed in it) still finds
 * its frame.
 */
const RETIRE_MS = 1000;

/**
 * The frames to draw for `latest`, the new page first: it lies under the page
 * on screen until `onLoad` says it is loaded, or the deadline passes. A page
 * that was on screen is `retired` for a moment after it goes.
 */
function useFrameHandover(latest: StagedPage | null, frames: Map<string, HTMLIFrameElement>) {
  const [shown, setShown] = useState<StagedPage | null>(null);
  const latestRef = useRef(latest);
  latestRef.current = latest;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const [retired, setRetired] = useState<StagedPage[]>([]);

  const show = useCallback(
    (page: StagedPage) => {
      if (latestRef.current !== page || shownRef.current === page) return;
      // The keyboard stays in the page when the frame that had it goes.
      const old = shownRef.current && frames.get(shownRef.current.token);
      if (old && document.activeElement === old) frames.get(page.token)?.focus();
      const gone = shownRef.current;
      if (gone) setRetired((held) => [...held, gone]);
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

  useEffect(() => {
    if (retired.length === 0) return;
    const timer = setTimeout(() => setRetired([]), RETIRE_MS);
    return () => clearTimeout(timer);
  }, [retired]);

  const pages = latest && shown && shown !== latest ? [latest, shown] : latest ? [latest] : [];
  return { pages, retired: retired.filter((r) => !pages.includes(r)), onLoad };
}

/** `fn`, run only while a budget of `rate` (a burst, then so many a second) has one left. */
function rationed<A extends unknown[]>(
  rate: { burst: number; perSecond: number },
  fn: (...args: A) => void,
) {
  const take = emitBudget(rate.burst, rate.perSecond, () => performance.now());
  return (...args: A) => {
    if (take()) fn(...args);
  };
}

/**
 * Reads what the page's frames post: scroll positions, titles, links, keys
 * and emits, each signed with its frame's token.
 */
function useBridgeMessages(
  framesRef: RefObject<Map<string, HTMLIFrameElement>>,
  scrollRef: RefObject<{ x: number; y: number }>,
  setTitle: (title: string) => void,
  onEmitRef: RefObject<((json: string) => void) | undefined>,
  onKeepRef: RefObject<(json: string, from: string) => void>,
  onCallRef: RefObject<((method: string, json: string) => void) | undefined>,
  guard: PageFocusGuard,
  onPressRef: RefObject<(() => void) | undefined>,
) {
  useEffect(() => {
    const emits = rationed(EMIT_RATE, (json: string) => onEmitRef.current?.(json));
    const keeps = rationed(KEEP_RATE, (json: string, from: string) =>
      onKeepRef.current(json, from),
    );
    const calls = rationed(CALL_RATE, (method: string, json: string) =>
      onCallRef.current?.(method, json),
    );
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
          replayKey(frame, framesRef.current.values(), message, guard.released);
          return;
        case 'press':
          guard.pressed(frame);
          onPressRef.current?.();
          return;
        case 'emit':
          emits(message.json);
          return;
        case 'keep':
          keeps(message.json, token);
          return;
        case 'call':
          calls(message.method, message.json);
          return;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [framesRef, scrollRef, setTitle, onEmitRef, onKeepRef, onCallRef, guard, onPressRef]);
}

/**
 * The scroll position and the kept value as live refs, started from what the
 * app held (`initial`); the scroll position goes to `onScroll` when the
 * component unmounts.
 */
function useHeldView(
  initial: PreviewView | null | undefined,
  onScroll: ((scroll: { x: number; y: number }) => void) | undefined,
) {
  const scrollRef = useRef(initial?.scroll ?? { x: 0, y: 0 });
  const viewRef = useRef(initial?.view ?? null);
  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;
  useEffect(() => () => onScrollRef.current?.(scrollRef.current), []);
  return { scrollRef, viewRef };
}

/**
 * Posting the kept value into frames. `postView(staged, always)` sends it into
 * `staged`'s frame, `always` also when the page was composed with it (a frame
 * just loaded has that one, so it is sent only a newer one). `onKeepRef` takes
 * a value kept in the frame of `from`: held, handed to the app, and posted
 * into the other frames.
 */
function useViewPosting(
  framesRef: RefObject<Map<string, HTMLIFrameElement>>,
  pagesRef: RefObject<StagedPage[]>,
  viewRef: RefObject<string | null>,
  onKeep: ((json: string) => void) | undefined,
) {
  const postView = useCallback(
    (staged: StagedPage, always = false) => {
      const json = viewRef.current;
      if (json === null || (!always && json === staged.view)) return;
      framesRef.current
        .get(staged.token)
        ?.contentWindow?.postMessage(viewMessage(json, staged.dataToken), '*');
    },
    [framesRef, viewRef],
  );
  const onKeepRef = useRef<(json: string, from: string) => void>(() => {});
  onKeepRef.current = (json, from) => {
    viewRef.current = json;
    onKeep?.(json);
    for (const staged of pagesRef.current) {
      if (staged.token !== from) postView(staged, true);
    }
  };
  return { postView, onKeepRef };
}

/** `doc` composed with what is known now and staged, again for each new document or theme. */
function useStagedPage(
  doc: PreviewDocument,
  theme: PreviewTheme | null,
  source: PreviewSource,
  {
    scrollRef,
    viewRef,
    dataRef,
  }: {
    scrollRef: RefObject<{ x: number; y: number }>;
    viewRef: RefObject<string | null>;
    dataRef: RefObject<string | null>;
  },
) {
  return useKeyedRequest(`${keyOf(doc)}:${theme ? keyOf(theme) : 0}`, async () => {
    const channel = newBridgeChannel();
    const view = viewRef.current;
    const url = await source.stagePage(
      await composePage(doc.text, source.readResource, {
        theme,
        scroll: scrollRef.current,
        channel,
        data: dataRef.current,
        view,
      }),
    );
    return { url, token: channel.token, dataToken: channel.dataToken, view };
  });
}

/** Posting the page's data into frames: a change of it to every one held, and on demand to one. */
function useDataPosting(
  framesRef: RefObject<Map<string, HTMLIFrameElement>>,
  pagesRef: RefObject<StagedPage[]>,
  data: string | null,
  dataRef: RefObject<string | null>,
) {
  /** The data known now, into `staged`'s frame; the bridge ignores a text it already has. */
  const postData = useCallback(
    (staged: StagedPage) => {
      const json = dataRef.current;
      if (json === null) return;
      // The frame's origin is opaque and cannot be named.
      framesRef.current
        .get(staged.token)
        ?.contentWindow?.postMessage(dataMessage(json, staged.dataToken), '*');
    },
    [framesRef, dataRef],
  );
  useEffect(() => {
    for (const staged of pagesRef.current) postData(staged);
  }, [data, postData, pagesRef]);
  return postData;
}

/** One staged page's frame; a `retired` one is blank, and only there to be heard. */
function PageFrame({
  staged,
  retired,
  framesRef,
  title,
  onLoad,
}: {
  staged: StagedPage;
  retired: boolean;
  framesRef: RefObject<Map<string, HTMLIFrameElement>>;
  title: string;
  onLoad: () => void;
}) {
  return (
    <iframe
      ref={(frame) => {
        if (frame) framesRef.current.set(staged.token, frame);
        else framesRef.current.delete(staged.token);
      }}
      className="preview-frame"
      data-retired={retired || undefined}
      aria-hidden={retired || undefined}
      tabIndex={retired ? -1 : undefined}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      title={title}
      src={retired ? 'about:blank' : staged.url}
      onLoad={retired ? undefined : onLoad}
    />
  );
}

/** What stands where a page was unloaded for taking the keyboard. */
function StoppedPage({ onShow }: { onShow: () => void }) {
  return (
    <WidgetMessage>
      <span className="preview-stopped">
        This page kept taking the keyboard, so it was closed.
        <button type="button" onClick={onShow}>
          Show it again
        </button>
      </span>
    </WidgetMessage>
  );
}

export function HtmlPreview({
  active,
  doc,
  theme,
  source,
  data,
  initial,
  onEmit,
  onKeep,
  onCall,
  onScroll,
  onPress,
}: {
  /** Whether this pane holds the keyboard. */
  active: boolean;
  doc: PreviewDocument;
  /** Null when opened with `--no-theme`. */
  theme: PreviewTheme | null;
  source: PreviewSource;
  /** The page's data file as JSON text; null when it has none (yet). */
  data: string | null;
  /** What the app held for this pane and file when this instance mounted. */
  initial?: PreviewView | null;
  /** A value the page emitted, as one line of JSON. */
  onEmit?: (json: string) => void;
  /** A value the page kept, as one line of JSON. */
  onKeep?: (json: string) => void;
  /** A method the page asked for: its name and arguments (one line of JSON). */
  onCall?: (method: string, json: string) => void;
  /** Where the page was scrolled to, when this instance goes. */
  onScroll?: (scroll: { x: number; y: number }) => void;
  /** The user pressed in the page. */
  onPress?: () => void;
}) {
  /** The frames on the page, by their page's token. */
  const framesRef = useRef(new Map<string, HTMLIFrameElement>());
  const onEmitRef = useLatest(onEmit);
  const onCallRef = useLatest(onCall);
  const onPressRef = useLatest(onPress);
  const dataRef = useLatest(data);
  const { scrollRef, viewRef } = useHeldView(initial, onScroll);
  const [title, setTitle] = useState('');
  const page = useStagedPage(doc, theme, source, { scrollRef, viewRef, dataRef });
  const handover = useFrameHandover(page.value, framesRef.current);
  const { retired, onLoad } = handover;
  /** The page unloaded for taking the keyboard, by its token. */
  const [stopped, setStopped] = useState<string | null>(null);
  const pages = handover.pages.filter((staged) => staged.token !== stopped);
  const guard = usePageFocusGuard(framesRef, active, setStopped);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const postData = useDataPosting(framesRef, pagesRef, data, dataRef);
  const { postView, onKeepRef } = useViewPosting(framesRef, pagesRef, viewRef, onKeep);

  useBridgeMessages(
    framesRef,
    scrollRef,
    setTitle,
    onEmitRef,
    onKeepRef,
    onCallRef,
    guard,
    onPressRef,
  );

  if (!page.value) {
    return <WidgetMessage>{page.error ?? 'Loading...'}</WidgetMessage>;
  }
  if (pages.length === 0) {
    return <StoppedPage onShow={() => setStopped(null)} />;
  }
  return [...pages, ...retired].map((staged) => (
    <PageFrame
      key={staged.token}
      staged={staged}
      retired={retired.includes(staged)}
      framesRef={framesRef}
      title={title || doc.name}
      onLoad={() => {
        postData(staged);
        postView(staged);
        onLoad(staged);
      }}
    />
  ));
}
