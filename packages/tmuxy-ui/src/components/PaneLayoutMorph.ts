import { useEffect, useLayoutEffect, useMemo } from 'react';
import { PANE_ENTER_FROM_OPACITY } from '../constants/layout';
import { cssDurationMs } from '../infra/dom/cssTiming';
import { paneBox, type PaneBox } from '../domain/paneGeometry';
import { hasOwnBox } from '../domain/paneLook';
import { useAppSelector } from '../machines/appHooks';
import { selectGridSlack } from '../machines/selectors/panesAndSidebars';
import { findEnterFromBox, flipFrom } from './paneTransitions';
import {
  commitLeaves,
  copyPane,
  dropLeave,
  foldedBox,
  liveLeaves,
  refoldLeave,
  sameLayout,
  samePanes,
  swept,
  type LeaveAnim,
} from './paneLeave';
import { parseSwipeNeighbor } from '../machines/gestures/gestures';
import type { TmuxPane } from '../domain/client';

export function useRenderedPanesAndView({
  visiblePanes,
  hiddenWindowPanes,
  paneKeyOverrides,
  zoomedPaneId,
  swipeNeighbor,
  charWidth,
  charHeight,
  centeringOffset,
}: {
  visiblePanes: readonly TmuxPane[];
  hiddenWindowPanes: readonly TmuxPane[];
  paneKeyOverrides: Readonly<Record<string, string>>;
  zoomedPaneId: string | null;
  swipeNeighbor: string | null;
  charWidth: number;
  charHeight: number;
  centeringOffset: { x: number; y: number };
}) {
  // A theme's padding: each card's share, as PaneLayout draws it.
  const slack = useAppSelector(selectGridSlack);
  // One list, sorted by effective key, so React reconciles by key across tab
  // switches: the other windows' panes stay mounted (hidden), and a tab switch
  // is a class swap, not a remount.
  const renderedPanes = useMemo(() => {
    const items: {
      pane: TmuxPane;
      hidden: boolean;
      zoomCollapsed: boolean;
      /** Which side a slide is pulling this pane's tab in from (0: not pulled in). */
      swipeSide: number;
    }[] = [];
    for (const pane of visiblePanes) {
      // Zoom-collapsed rather than dropped: it keeps its DOM, so unzoom restores
      // it instantly, and unlike a window-hidden pane it is rendered, so zoom
      // in and out animate.
      const hiddenByZoom = zoomedPaneId !== null && pane.tmuxId !== zoomedPaneId;
      items.push({ pane, hidden: hiddenByZoom, zoomCollapsed: hiddenByZoom, swipeSide: 0 });
    }
    // The tab a slide is pulling in is drawn with its real, already-mounted panes.
    const [neighborId, side] = parseSwipeNeighbor(swipeNeighbor);
    for (const pane of hiddenWindowPanes) {
      const pulledIn = pane.windowId === neighborId;
      items.push({ pane, hidden: !pulledIn, zoomCollapsed: false, swipeSide: pulledIn ? side : 0 });
    }
    items.sort((a, b) => {
      const ka = paneKeyOverrides[a.pane.tmuxId] ?? a.pane.tmuxId;
      const kb = paneKeyOverrides[b.pane.tmuxId] ?? b.pane.tmuxId;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return items;
  }, [visiblePanes, hiddenWindowPanes, paneKeyOverrides, zoomedPaneId, swipeNeighbor]);

  const currView = useMemo(() => {
    const view = new Map<string, RenderedPaneView>();
    for (const { pane, hidden } of renderedPanes) {
      const key = paneKeyOverrides[pane.tmuxId] ?? pane.tmuxId;
      view.set(key, {
        pane,
        hidden,
        box: hidden
          ? null
          : paneBox(
              pane,
              charWidth,
              charHeight,
              centeringOffset.x,
              centeringOffset.y,
              slack.panes.get(pane.tmuxId),
            ),
      });
    }
    return view;
  }, [renderedPanes, paneKeyOverrides, charWidth, charHeight, centeringOffset, slack]);

  return { renderedPanes, currView };
}

// Keyed by the effective React key (paneKeyOverrides honored), so the
// optimistic placeholder→real-id morph reads as the same pane and never
// re-triggers an enter animation.
export interface RenderedPaneView {
  pane: TmuxPane;
  hidden: boolean;
  box: PaneBox | null;
}

export interface EnterAnim {
  fromBox: PaneBox;
  flipped: boolean;
  startedAt: number;
  /** A member leaving its group by a Shift drag: it fades in on its own, shorter clock. */
  groupLeave?: boolean;
  timer?: number;
  unlisten?: () => void;
}

export interface ShiftAnim {
  timer?: number;
  unlisten?: () => void;
}

/**
 * The panes a zoom out brings back (`.pane-zoom-expanding`), and those of
 * them it caught still fading out (`.pane-zoom-reversing`): those turn round
 * at once, without the wait the others keep.
 */
export interface ZoomExpand {
  keys: Set<string>;
  reversing: Set<string>;
  timer?: number;
}

export interface RenderItem {
  key: string;
  pane: TmuxPane;
  hidden: boolean;
  zoomCollapsed: boolean;
  swipeSide: number;
  /** A pane joined to a group by a Shift drag, folding into its new tab's box. */
  foldTo?: PaneBox;
}

// How the JS timers outlive the CSS transition, so the lifecycle class is
// never removed while the transition is still running.
export const ANIM_TIMER_SLACK_MS = 40;

// Geometry properties whose `transitionend` on the pane itself marks its
// enter/shift morph as finished — the lifecycle class comes off on that
// event, not on a clock: under load the transition can start late, and a
// class dropped mid-flight leaves the panes overlapping for the next paint.
export const MORPH_PROPERTIES = new Set(['left', 'top', 'width', 'height']);
/**
 * Fallback for a morph that never transitions (from- and to-box coincide, or
 * animations are disabled): long enough that a running transition always
 * ends first, short enough to be invisible — the class only sets timings.
 * Four times the longest of the pane transitions as `el` computes them.
 */
export function morphFallbackMs(el: Element): number {
  const longest = Math.max(
    cssDurationMs(el, '--transition-pane-enter'),
    cssDurationMs(el, '--transition-pane-zoom'),
    cssDurationMs(el, '--transition-pane-size'),
    // A member leaving its group fades in even where boxes land at once.
    cssDurationMs(el, '--transition-group-leave-fade'),
  );
  return longest * 4;
}

// A pane that disappears this soon after entering is a transient (e.g. the
// intermediate split of a CLI float-create) — drop it instantly instead of
// running a leave morph for a pane the user never meant to see.
const TRANSIENT_PANE_MS = 300;

export function onMorphEnd(node: HTMLElement, done: () => void): () => void {
  const handler = (e: TransitionEvent) => {
    if (e.target !== node || !MORPH_PROPERTIES.has(e.propertyName)) return;
    node.removeEventListener('transitionend', handler);
    done();
  };
  node.addEventListener('transitionend', handler);
  return () => node.removeEventListener('transitionend', handler);
}

/** A pane a zoom covered that is still drawn: its fade out had not ended. */
function stillDrawn(container: HTMLElement | null, key: string): boolean {
  const node = container?.querySelector<HTMLElement>(
    `[data-pane-key="${key}"].pane-zoom-collapsing`,
  );
  return !!node && parseFloat(getComputedStyle(node).opacity) > 0;
}

/** Whether `node` has a geometry transition still waiting to run or running. */
const morphRunning = (node: HTMLElement) =>
  'getAnimations' in node &&
  node
    .getAnimations()
    .some((a) => a instanceof CSSTransition && MORPH_PROPERTIES.has(a.transitionProperty));

/**
 * Calls `finish` after morphFallbackMs, into `holder.timer`, unless `node`
 * still runs its morph then: under load a transition can start a second
 * after its FLIP, and ending it early drops the class mid-flight, which
 * snaps the pane to its end box. A running morph rearms the timer; its own
 * `transitionend` (onMorphEnd) ends it first.
 */
export function armMorphFallback(
  holder: { timer?: number },
  node: HTMLElement | null | undefined,
  root: Element,
  finish: () => void,
): void {
  const ms = morphFallbackMs(node ?? root);
  const check = () => {
    if (node && morphRunning(node)) holder.timer = window.setTimeout(check, ms);
    else finish();
  };
  holder.timer = window.setTimeout(check, ms);
}

/**
 * Where a pane is drawn this frame, in the layout's coordinates: between its
 * boxes while a morph is in flight. Read off the computed style, which a
 * running transition writes, so the app's own scale does not enter it.
 */
export function drawnBox(node: HTMLElement): PaneBox {
  const s = getComputedStyle(node);
  return {
    left: parseFloat(s.left),
    top: parseFloat(s.top),
    width: parseFloat(s.width),
    height: parseFloat(s.height),
  };
}

interface DetectPaneLifecycleArgs {
  /** The layout, to read where a pane still morphing is drawn. */
  layoutRef: React.RefObject<HTMLDivElement | null>;
  lifecycleEnabled: boolean;
  prevView: Map<string, RenderedPaneView> | null;
  currView: Map<string, RenderedPaneView>;
  zoomedPaneId: string | null;
  prevZoomedRef: React.MutableRefObject<string | null>;
  zoomExpandRef: React.MutableRefObject<ZoomExpand | null>;
  container: HTMLElement | null;
  paneKeyOverrides: Readonly<Record<string, string>>;
  allPanes: readonly TmuxPane[];
  prevAllPaneIdsRef: React.MutableRefObject<Set<string>>;
  enterAnimsRef: React.MutableRefObject<Map<string, EnterAnim>>;
  shiftAnimsRef: React.MutableRefObject<Map<string, ShiftAnim>>;
  leavingRef: React.MutableRefObject<Map<string, LeaveAnim>>;
  draggedPaneId: string | null;
  groupSwitchPanes: ReadonlySet<string> | null;
  /** Other motions (a group join's fold, a stack's Shift drop landing) that hold the shifts open, as an enter or a leave does. */
  holdShifts: readonly boolean[];
}

export function detectPaneLifecycle({
  layoutRef,
  lifecycleEnabled,
  prevView,
  currView,
  zoomedPaneId,
  prevZoomedRef,
  zoomExpandRef,
  container,
  paneKeyOverrides,
  allPanes,
  prevAllPaneIdsRef,
  enterAnimsRef,
  shiftAnimsRef,
  leavingRef,
  draggedPaneId,
  groupSwitchPanes,
  holdShifts,
}: DetectPaneLifecycleArgs): void {
  if (!lifecycleEnabled) {
    // The growth these held open belongs to a layout that no longer exists.
    for (const l of leavingRef.current.values()) l.cancelled = true;
  }

  if (lifecycleEnabled && prevView) {
    const prevBoxes = new Map<string, PaneBox>();
    for (const [key, v] of prevView) if (!v.hidden && v.box) prevBoxes.set(key, v.box);
    const currBoxes = new Map<string, PaneBox>();
    for (const [key, v] of currView) if (!v.hidden && v.box) currBoxes.set(key, v.box);

    // A new layout while a copy is folding: it goes at once, as the panes
    // left move on to the new layout from where they are drawn. The same
    // panes of a layout with boxes of its own, laid out again (a stack folded
    // again at its new height after the close), keep the close and its clock.
    const ownBoxes = [...currView.values()].some((v) => hasOwnBox(v.pane));
    if (ownBoxes && samePanes(prevBoxes, currBoxes)) {
      for (const l of leavingRef.current.values()) refoldLeave(l, prevBoxes, currBoxes);
    } else if (!sameLayout(prevBoxes, currBoxes)) {
      for (const l of leavingRef.current.values()) if (l.started) l.cancelled = true;
    }

    // Zoom transition. The zooming pane's own grow/shrink is animated by the
    // zoom MutationObserver, from the geometry the DOM actually had; this only
    // tags the siblings.
    if (zoomedPaneId !== prevZoomedRef.current) {
      const zoomingIn = zoomedPaneId !== null;
      const changedId = zoomedPaneId ?? prevZoomedRef.current;
      const changedKey = changedId ? (paneKeyOverrides[changedId] ?? changedId) : undefined;
      // Zoom-out: the siblings (everything but the shrinking pane) come back
      // where they were. Tag them so a gated transition survives the
      // suppression class the unzoom sets; one still drawn (its fade out not
      // over) is turned round at once.
      if (!zoomingIn) {
        const keys = new Set<string>();
        const reversing = new Set<string>();
        for (const key of currBoxes.keys()) {
          if (key === changedKey) continue;
          keys.add(key);
          if (stillDrawn(container, key)) reversing.add(key);
        }
        // A second zoom-out within the first's window: its timer would end
        // this tag early.
        const previous = zoomExpandRef.current;
        if (previous?.timer !== undefined) clearTimeout(previous.timer);
        zoomExpandRef.current = keys.size > 0 ? { keys, reversing } : null;
      }
    }

    // A key entering or leaving the render is not enough: group siblings and
    // float panes are left out of renderedPanes while alive in the model, so
    // only a pane new to (or gone from) the model morphs.
    const allPaneIds = new Set<string>();
    for (const p of allPanes) allPaneIds.add(p.tmuxId);
    const prevAllPaneIds = prevAllPaneIdsRef.current;

    // A pane still morphing is drawn between its boxes: a split of it opens
    // from the edge drawn, not the one it is heading for.
    const drawn = (key: string): PaneBox | null => {
      if (!enterAnimsRef.current.has(key) && !shiftAnimsRef.current.has(key)) return null;
      const node = layoutRef.current?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`);
      return node ? drawnBox(node) : null;
    };

    // Enters FLIP from the split side's edge of the pane that made room, or
    // fade in place when nothing plausibly shrank for it.
    for (const [key, v] of currView) {
      if (v.hidden || !v.box || prevView.has(key) || enterAnimsRef.current.has(key)) continue;
      const leave = leavingRef.current.get(key);
      if (leave) {
        // Kill rollback: the pane came back mid-exit — cancel the leave.
        leave.cancelled = true;
        continue;
      }
      if (prevAllPaneIds.has(v.pane.tmuxId)) continue; // moved, not born
      enterAnimsRef.current.set(key, {
        fromBox: findEnterFromBox(v.box, prevBoxes, currBoxes, drawn) ?? v.box,
        flipped: false,
        startedAt: performance.now(),
      });
    }

    // A key that merely went hidden (break-pane, hidden windows) stays in currView.
    for (const [key, v] of prevView) {
      if (currView.has(key) || v.hidden || !v.box || leavingRef.current.has(key)) continue;
      if (allPaneIds.has(v.pane.tmuxId)) continue; // moved, not dead
      const enter = enterAnimsRef.current.get(key);
      if (enter && performance.now() - enter.startedAt < TRANSIENT_PANE_MS) continue;
      const node = container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`);
      leavingRef.current.set(key, {
        pane: v.pane,
        ...(node
          ? { copy: copyPane(node, key), to: foldedBox(v.box, swept(prevBoxes, currBoxes)) }
          : {}),
      });
    }

    // Shifts: while any enter/leave is in flight, pre-existing panes whose
    // box changed must animate on the lifecycle's clock (not the generic
    // 100ms layout transition) so the converging edges track.
    if (
      enterAnimsRef.current.size > 0 ||
      liveLeaves(leavingRef.current) > 0 ||
      holdShifts.some(Boolean)
    ) {
      for (const [key, v] of currView) {
        if (v.hidden || !v.box) continue;
        if (enterAnimsRef.current.has(key) || shiftAnimsRef.current.has(key)) continue;
        if (v.pane.tmuxId === draggedPaneId) continue;
        if (groupSwitchPanes?.has(v.pane.tmuxId)) continue;
        const prev = prevView.get(key);
        if (!prev || prev.hidden || !prev.box) continue;
        const b = v.box;
        const p = prev.box;
        if (p.left !== b.left || p.top !== b.top || p.width !== b.width || p.height !== b.height) {
          shiftAnimsRef.current.set(key, {});
        }
      }
    }
  }
}

interface UsePaneMorphCommitArgs {
  containerRef: React.RefObject<HTMLDivElement | null>;
  currView: Map<string, RenderedPaneView>;
  zoomedPaneId: string | null;
  activeWindowId: string | null;
  allPanes: readonly TmuxPane[];
  enterAnimsRef: React.MutableRefObject<Map<string, EnterAnim>>;
  shiftAnimsRef: React.MutableRefObject<Map<string, ShiftAnim>>;
  leavingRef: React.MutableRefObject<Map<string, LeaveAnim>>;
  zoomExpandRef: React.MutableRefObject<ZoomExpand | null>;
  prevZoomedRef: React.MutableRefObject<string | null>;
  prevViewRef: React.MutableRefObject<Map<string, RenderedPaneView> | null>;
  prevActiveWindowIdRef: React.MutableRefObject<string | null | undefined>;
  prevAllPaneIdsRef: React.MutableRefObject<Set<string>>;
  bumpAnimTick: () => void;
}

export function usePaneMorphCommit({
  containerRef,
  currView,
  zoomedPaneId,
  activeWindowId,
  allPanes,
  enterAnimsRef,
  shiftAnimsRef,
  leavingRef,
  zoomExpandRef,
  prevZoomedRef,
  prevViewRef,
  prevActiveWindowIdRef,
  prevAllPaneIdsRef,
  bumpAnimTick,
}: UsePaneMorphCommitArgs): void {
  useLayoutEffect(() => {
    const container = containerRef.current;
    const timingRoot = container ?? document.documentElement;

    for (const [key, anim] of enterAnimsRef.current) {
      if (!currView.has(key)) {
        if (anim.timer !== undefined) clearTimeout(anim.timer);
        anim.unlisten?.();
        enterAnimsRef.current.delete(key);
      }
    }
    for (const [key, shift] of shiftAnimsRef.current) {
      if (!currView.has(key)) {
        if (shift.timer !== undefined) clearTimeout(shift.timer);
        shift.unlisten?.();
        shiftAnimsRef.current.delete(key);
      }
    }

    // FLIP from the from-box, transparent (flipFrom).
    for (const [key, anim] of enterAnimsRef.current) {
      if (anim.flipped) continue;
      anim.flipped = true;
      const node = container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`);
      if (node) flipFrom(node, anim.fromBox, PANE_ENTER_FROM_OPACITY);
      const finish = () => {
        anim.unlisten?.();
        if (anim.timer !== undefined) clearTimeout(anim.timer);
        enterAnimsRef.current.delete(key);
        bumpAnimTick();
      };
      if (node) anim.unlisten = onMorphEnd(node, finish);
      armMorphFallback(anim, node, timingRoot, finish);
    }

    for (const [key, shift] of shiftAnimsRef.current) {
      if (shift.timer !== undefined) continue;
      const finish = () => {
        shift.unlisten?.();
        if (shift.timer !== undefined) clearTimeout(shift.timer);
        shiftAnimsRef.current.delete(key);
        bumpAnimTick();
      };
      const node = container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`);
      if (node) shift.unlisten = onMorphEnd(node, finish);
      armMorphFallback(shift, node, timingRoot, finish);
    }

    const ze = zoomExpandRef.current;
    if (ze && ze.timer === undefined) {
      ze.timer = window.setTimeout(
        () => {
          zoomExpandRef.current = null;
          bumpAnimTick();
        },
        Math.max(
          cssDurationMs(timingRoot, '--transition-pane-zoom'),
          cssDurationMs(timingRoot, '--zoom-others-in-delay') +
            cssDurationMs(timingRoot, '--transition-pane-zoom-fade'),
        ) + ANIM_TIMER_SLACK_MS,
      );
    }
    prevZoomedRef.current = zoomedPaneId;
    commitLeaves(leavingRef.current, container, timingRoot, ANIM_TIMER_SLACK_MS, bumpAnimTick);

    prevViewRef.current = currView;
    prevActiveWindowIdRef.current = activeWindowId;
    prevAllPaneIdsRef.current = new Set(allPanes.map((p) => p.tmuxId));
  });

  // The Maps themselves are stable instances — capture them once so the
  // unmount cleanup reads their final contents.
  useEffect(() => {
    const enters = enterAnimsRef.current;
    const shifts = shiftAnimsRef.current;
    const leaves = leavingRef.current;
    return () => {
      for (const a of enters.values()) {
        if (a.timer !== undefined) clearTimeout(a.timer);
        a.unlisten?.();
      }
      for (const s of shifts.values()) {
        if (s.timer !== undefined) clearTimeout(s.timer);
        s.unlisten?.();
      }
      for (const l of leaves.values()) dropLeave(l);
      const ze = zoomExpandRef.current;
      if (ze?.timer !== undefined) clearTimeout(ze.timer);
    };
  }, [enterAnimsRef, shiftAnimsRef, leavingRef, zoomExpandRef]);
}
