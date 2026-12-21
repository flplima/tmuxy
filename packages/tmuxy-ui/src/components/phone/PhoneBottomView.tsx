/**
 * PhoneBottomView — under the bar below the key row (PhoneDivider), the views
 * of the area `phone.bottom` side by side, in its order: by default the app
 * menu (PhoneMenu), the tabs/panes tree and the side pane (PhoneDock), and
 * any `list` panel the layout adds (SidebarList). The tab bar along the top
 * picks one, and a sideways swipe slides to the view beside as a swipe
 * between tabs does (components/phone/bottomSlide.ts); the swipe is the
 * sheet's, not a view's. The track moves on an inline transform
 * while the finger has it; React only mounts and unmounts the view riding
 * beside. While the phone's keyboard is up it is the part that gives.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SidebarTree } from '../SidebarTree';
import { SidebarList } from '../SidebarList';
import { MenuIcon } from '../menus/MenuIcons';
import { PhoneMenu } from './PhoneMenu';
import { PhoneDock } from './PhoneDock';
import { PhoneAskSheet } from './PhoneAskSheet';
import { LinkLatencyBadge } from '../LinkLatencyBadge';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import { selectPhoneBottomView, selectPhoneBottomViews } from '../../machines/selectors/layout';
import { selectPhoneBottomAskPaneId } from '../../machines/selectors/keyboard';
import type { PhoneView, PhoneViewKind } from '../../domain/ui/phoneAreas';
import { SWIPE_EASING } from '../../machines/gestures/gestures';
import { prefersReducedMotion } from '../../infra/dom/reducedMotion';
import {
  neighborSide,
  neighborView,
  releaseBottomSlide,
  trackOffset,
  watchDetachedTouch,
  type NeighborSide,
} from './bottomSlide';
import { decideIntent, releaseSpeed, type TouchIntent, type TouchPoint } from './touchGesture';

/** Recent samples of a slide, for the speed it is released at. */
const SPEED_SAMPLES = 4;

const AREA = 'phone.bottom';

function useBottomSlide(ids: readonly string[], view: string, disabled: boolean) {
  const send = useAppSend();
  const trackRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<TouchPoint | null>(null);
  const intentRef = useRef<TouchIntent>('undecided');
  const widthRef = useRef(0);
  const dxRef = useRef(0);
  const samplesRef = useRef<TouchPoint[]>([]);
  const settleTimerRef = useRef<number | null>(null);
  const stopTargetWatchRef = useRef<(() => void) | null>(null);
  // The neighbour is mounted only while a slide lasts.
  const [neighbor, setNeighbor] = useState<NeighborSide | null>(null);
  const [settling, setSettling] = useState(false);

  const stopTargetWatch = useCallback(() => {
    stopTargetWatchRef.current?.();
    stopTargetWatchRef.current = null;
  }, []);

  const moveTrack = (dx: number, transition: string) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = transition;
    track.style.transform = dx === 0 ? '' : `translateX(${dx}px)`;
  };

  useEffect(() => {
    if (!disabled) return;
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    stopTargetWatch();
    startRef.current = null;
    setNeighbor(null);
    setSettling(false);
  }, [disabled, stopTargetWatch]);

  useEffect(
    () => () => {
      stopTargetWatch();
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    },
    [stopTargetWatch],
  );

  const handleMove = useCallback(
    (t: { clientX: number; clientY: number } | undefined, timeStamp: number) => {
      const start = startRef.current;
      if (!start || !t) return;
      const now = { x: t.clientX, y: t.clientY, t: timeStamp };
      if (intentRef.current === 'undecided') intentRef.current = decideIntent(start, now, true);
      if (intentRef.current !== 'swipe') return;
      const dx = now.x - start.x;
      dxRef.current = dx;
      const samples = samplesRef.current;
      samples.push(now);
      if (samples.length > SPEED_SAMPLES) samples.splice(0, samples.length - SPEED_SAMPLES);
      setNeighbor((side) => neighborSide(dx) ?? side);
      moveTrack(trackOffset(ids, view, dx), 'none');
    },
    [ids, view],
  );

  const handleEnd = useCallback(
    (t: { clientX: number } | undefined) => {
      stopTargetWatch();
      const start = startRef.current;
      startRef.current = null;
      if (!start || intentRef.current !== 'swipe') return;
      const dx = t ? t.clientX - start.x : dxRef.current;
      const { target, next, settleMs } = releaseBottomSlide(
        ids,
        view,
        dx,
        releaseSpeed(samplesRef.current),
        widthRef.current,
      );
      setSettling(true);
      // Under reduced motion the track lands at once; the view still switches on the clock.
      moveTrack(target, `transform ${prefersReducedMotion() ? 0 : settleMs}ms ${SWIPE_EASING}`);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        if (next) send({ type: 'SET_PHONE_BOTTOM_VIEW', view: next });
        moveTrack(0, 'none');
        setNeighbor(null);
        setSettling(false);
      }, settleMs);
    },
    [send, ids, view, stopTargetWatch],
  );

  const moveRef = useRef(handleMove);
  moveRef.current = handleMove;
  const endRef = useRef(handleEnd);
  endRef.current = handleEnd;

  // Travel that is not mostly sideways is left to the view's scroll or the
  // pane's own gestures. A finger that lands while a release is still
  // settling starts nothing: the settle is short.
  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const t = e.touches[0];
      const onTabs = (e.target as Element | null)?.closest?.('.phone-tabs');
      if (disabled || !t || e.touches.length !== 1 || settling || onTabs) {
        // A second finger makes it the browser's pinch: a slide begun goes back.
        if (startRef.current && intentRef.current === 'swipe') {
          moveTrack(0, 'none');
          setNeighbor(null);
        }
        stopTargetWatch();
        startRef.current = null;
        return;
      }
      const start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
      startRef.current = start;
      intentRef.current = 'undecided';
      widthRef.current = e.currentTarget.getBoundingClientRect().width;
      dxRef.current = 0;
      samplesRef.current = [start];
      stopTargetWatch();
      stopTargetWatchRef.current = watchDetachedTouch(
        e.target,
        (ev) => moveRef.current(ev.touches[0], ev.timeStamp),
        (ev) => endRef.current(ev.changedTouches[0]),
      );
    },
    [disabled, settling, stopTargetWatch],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => handleMove(e.touches[0], e.timeStamp),
    [handleMove],
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => handleEnd(e.changedTouches[0]),
    [handleEnd],
  );

  const touchHandlers = disabled
    ? {}
    : { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd };
  const sliding = !disabled && neighbor ? (settling ? 'settling' : 'tracking') : undefined;
  return { trackRef, neighbor, sliding, touchHandlers };
}

function PhoneBottomStage({
  views,
  shown,
  view,
  ids,
  trackRef,
  neighbor,
}: {
  views: readonly PhoneView[];
  shown: PhoneView | null;
  view: string;
  ids: readonly string[];
  trackRef: React.RefObject<HTMLDivElement | null>;
  neighbor: NeighborSide | null;
}) {
  const send = useAppSend();
  const besideId = neighbor ? neighborView(ids, view, neighbor) : null;
  const beside = views.find((v) => v.id === besideId) ?? null;
  return (
    <>
      <PhoneTabs
        views={views}
        view={view}
        onPick={(picked) => send({ type: 'SET_PHONE_BOTTOM_VIEW', view: picked })}
      />
      <div className="phone-bottom-stage">
        <div ref={trackRef} className="phone-bottom-track">
          {shown && (
            <div className="phone-bottom-panel">
              <ViewBody view={shown} />
            </div>
          )}
          {neighbor && beside && (
            <div className={`phone-bottom-panel phone-bottom-panel-${neighbor}`} aria-hidden="true">
              <ViewBody view={beside} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export const PhoneBottomView = memo(function PhoneBottomView() {
  const askPaneId = useAppSelector(selectPhoneBottomAskPaneId);
  const views = useAppSelector(selectPhoneBottomViews);
  const shown = useAppSelector(selectPhoneBottomView);
  const view = shown?.id ?? '';
  const ids = useMemo(() => views.map((v) => v.id), [views]);
  const slide = useBottomSlide(ids, view, askPaneId !== null);
  const viewKind = askPaneId ? 'ask' : shown?.kind;

  return (
    <div
      className={`phone-bottom${viewKind ? ` phone-bottom-${viewKind}` : ''}`}
      data-testid="phone-bottom"
      data-view={viewKind}
      data-item={askPaneId ? undefined : shown?.id}
      data-area={AREA}
      data-sliding={slide.sliding}
      {...slide.touchHandlers}
    >
      {askPaneId ? (
        <PhoneAskSheet paneId={askPaneId} />
      ) : (
        <PhoneBottomStage
          views={views}
          shown={shown}
          view={view}
          ids={ids}
          trackRef={slide.trackRef}
          neighbor={slide.neighbor}
        />
      )}
    </div>
  );
});

/** What a view draws. */
function ViewBody({ view }: { view: PhoneView }) {
  switch (view.kind) {
    case 'menu':
      return <PhoneMenu />;
    case 'tree':
      return (
        <div className="phone-tree">
          <SidebarTree focused={false} />
        </div>
      );
    case 'dock':
      return <PhoneDock />;
    case 'list':
      return view.panel ? (
        <SidebarList side={null} area={AREA} panel={view.panel} focused={false} />
      ) : null;
  }
}

/** A built-in view's own glyph; a `list` with no icon of its own draws the list's. */
function TabIcon({ view }: { view: PhoneViewKind }) {
  return (
    <svg
      className="phone-tab-icon"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {view === 'menu' && <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />}
      {view === 'tree' && (
        <>
          <rect x="1.5" y="1.5" width="6" height="3" rx="1" />
          <path d="M4 4.5V12h3.5M4 8h3.5" />
          <rect x="8.5" y="6.5" width="6" height="3" rx="1" />
          <rect x="8.5" y="10.5" width="6" height="3" rx="1" />
        </>
      )}
      {view === 'dock' && (
        <>
          <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
          <path d="M4.5 6.5L6.5 8l-2 1.5M8.5 10h3" />
        </>
      )}
      {view === 'list' && <path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5" />}
    </svg>
  );
}

/** The tab bar over the views: an icon beside a name for each, the one in front underlined; after them, the link's round trip when it is slow. */
function PhoneTabs({
  views,
  view,
  onPick,
}: {
  views: readonly PhoneView[];
  view: string;
  onPick: (view: string) => void;
}) {
  return (
    <div className="phone-tabs" role="tablist" aria-label="Views">
      {views.map((v) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          className={`phone-tab${v.id === view ? ' is-active' : ''}`}
          aria-selected={v.id === view}
          data-view={v.kind}
          data-item={v.id}
          data-area={AREA}
          onClick={() => onPick(v.id)}
        >
          {v.icon ? <MenuIcon name={v.icon} /> : <TabIcon view={v.kind} />}
          <span className="phone-tab-label">{v.title}</span>
        </button>
      ))}
      <LinkLatencyBadge explainOnTap />
    </div>
  );
}
