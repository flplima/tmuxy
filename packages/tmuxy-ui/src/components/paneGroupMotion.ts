/**
 * The pane group motions (docs/STATE-MANAGEMENT-UPDATES.md "Pane enter/leave
 * animations"): a member coming into view by a switch fades in where it is;
 * a pane joined by a Shift drag folds into its new tab in the group's header
 * while fading; a member taken out by a Shift drag opens out of its tab into
 * the half it was dropped on. The two drags are told apart from any other
 * change by the intent the drag left behind: the tab's box, measured while
 * the drag was over its target, is where the fold ends and the open starts.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useAppSelector } from '../machines/appHooks';
import { selectShiftJoinTarget, selectShiftLeave } from '../machines/selectors/layout';
import type { PaneBox } from '../domain/paneGeometry';
import type { TmuxPane } from '../domain/client';
import { cssDurationMs } from '../infra/dom/cssTiming';
import {
  ANIM_TIMER_SLACK_MS,
  onMorphEnd,
  type EnterAnim,
  type RenderedPaneView,
} from './PaneLayoutMorph';

/** What a Shift drag was about to do when it was released, and the tab it was about. */
export interface GroupIntent {
  kind: 'join' | 'leave';
  paneId: string;
  /** The tab's box in the pane area: the ghost tab of a join, the member's own tab of a leave. */
  tabBox: PaneBox;
  /** When the drag ended; null while it goes on. */
  endedAt: number | null;
}

/** How long a released intent waits for tmux to report the group change. */
const INTENT_TTL_MS = 3000;

/** A joined pane folding into its tab: drawn from `fromBox` to `toBox`, then gone. */
export interface JoinFold {
  pane: TmuxPane;
  fromBox: PaneBox;
  toBox: PaneBox;
  flipped: boolean;
  timer?: number;
  unlisten?: () => void;
}

export interface GroupMotionRefs {
  intent: React.MutableRefObject<GroupIntent | null>;
  folds: React.MutableRefObject<Map<string, JoinFold>>;
  switchIns: React.MutableRefObject<Map<string, number | undefined>>;
}

function useGroupMotionRefs(): GroupMotionRefs {
  return {
    intent: useRef<GroupIntent | null>(null),
    folds: useRef(new Map<string, JoinFold>()),
    switchIns: useRef(new Map<string, number | undefined>()),
  };
}

/** `el`'s box in the pane area's coordinates. */
function boxIn(container: HTMLElement, el: Element): PaneBox {
  const a = container.getBoundingClientRect();
  const b = el.getBoundingClientRect();
  return { left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height };
}

/**
 * Keeps the intent of a Shift drag up to date while it is over its target
 * (the ghost tab of a join, the member's tab of a leave), and marks it
 * released when the drag ends there. Moved off its target, the intent goes.
 */
function useGroupIntent(
  refs: GroupMotionRefs,
  containerRef: React.RefObject<HTMLDivElement | null>,
  joining: string | null,
  leaving: string | null,
  dragging: boolean,
): void {
  useLayoutEffect(() => {
    const container = containerRef.current;
    const intent = refs.intent;
    if (!dragging) {
      if (intent.current && intent.current.endedAt === null) {
        intent.current = { ...intent.current, endedAt: performance.now() };
      }
      return;
    }
    const kind = joining ? 'join' : leaving ? 'leave' : null;
    const paneId = joining ?? leaving;
    const tab =
      container && paneId
        ? container.querySelector(
            joining ? `[data-ghost-tab="${paneId}"]` : `.pane-tab[data-pane-tab="${paneId}"]`,
          )
        : null;
    intent.current =
      kind && paneId && tab && container
        ? { kind, paneId, tabBox: boxIn(container, tab), endedAt: null }
        : null;
  });
}

/**
 * The group motions' state for the pane area: their refs, kept up to date
 * with the Shift drag's intent, and the panes that are members of a group.
 */
export function usePaneGroupMotion(
  containerRef: React.RefObject<HTMLDivElement | null>,
  draggedPaneId: string | null,
  dragging: boolean,
): { refs: GroupMotionRefs; groupedPaneIds: ReadonlySet<string> } {
  const shiftJoinTarget = useAppSelector(selectShiftJoinTarget);
  const shiftLeaving = useAppSelector(selectShiftLeave)?.paneId ?? null;
  const paneGroups = useAppSelector((ctx) => ctx.paneGroups);
  const groupedPaneIds = useMemo(
    () => new Set(Object.values(paneGroups).flatMap((g) => g.paneIds)),
    [paneGroups],
  );
  const refs = useGroupMotionRefs();
  useGroupIntent(
    refs,
    containerRef,
    shiftJoinTarget ? draggedPaneId : null,
    shiftLeaving,
    dragging,
  );
  return { refs, groupedPaneIds };
}

/** The released intent of `kind` for `paneId`, taken: it is used once. */
function takeIntent(
  refs: GroupMotionRefs,
  kind: GroupIntent['kind'],
  paneId: string,
): GroupIntent | null {
  const intent = refs.intent.current;
  if (!intent || intent.endedAt === null) return null;
  if (performance.now() - intent.endedAt > INTENT_TTL_MS) {
    refs.intent.current = null;
    return null;
  }
  if (intent.kind !== kind || intent.paneId !== paneId) return null;
  refs.intent.current = null;
  return intent;
}

interface DetectGroupMotionsArgs {
  refs: GroupMotionRefs;
  prevView: Map<string, RenderedPaneView>;
  currView: Map<string, RenderedPaneView>;
  prevAllPaneIds: Set<string>;
  allPanes: readonly TmuxPane[];
  groupedPaneIds: ReadonlySet<string>;
  enterAnims: Map<string, EnterAnim>;
}

/**
 * Tags this render's group motions; called in the render phase, before the
 * layout morph's own detection, and only adds (StrictMode renders twice).
 * Returns whether a fold is in flight, which holds the other panes' shifts on
 * the pane clock as an enter or a leave does.
 */
export function detectGroupMotions({
  enabled,
  prevView,
  ...rest
}: Omit<DetectGroupMotionsArgs, 'prevView'> & {
  enabled: boolean;
  prevView: Map<string, RenderedPaneView> | null;
}): boolean {
  if (!enabled || !prevView) return false;
  const args = { ...rest, prevView };
  detectAppearing(args);
  detectFolding(args);
  return args.refs.folds.current.size > 0;
}

/** A pane come into view: a member out of a Shift drag opens from its tab, a switched-in one fades. */
function detectAppearing({
  refs,
  prevView,
  currView,
  prevAllPaneIds,
  groupedPaneIds,
  enterAnims,
}: DetectGroupMotionsArgs): void {
  for (const [key, v] of currView) {
    if (v.hidden || !v.box) continue;
    const before = prevView.get(key);
    if (before && !before.hidden) continue;
    // A pane new to the model is a split's, the layout morph's to animate.
    if (!prevAllPaneIds.has(v.pane.tmuxId) || enterAnims.has(key)) continue;
    const leave = takeIntent(refs, 'leave', v.pane.tmuxId);
    if (leave) {
      enterAnims.set(key, {
        fromBox: leave.tabBox,
        flipped: false,
        startedAt: performance.now(),
        groupLeave: true,
      });
    } else if (groupedPaneIds.has(v.pane.tmuxId) && !refs.switchIns.current.has(key)) {
      refs.switchIns.current.set(key, undefined);
    }
  }
}

/** A pane gone from view that a Shift drag joined to a group: it folds into its tab. */
function detectFolding({ refs, prevView, currView, allPanes }: DetectGroupMotionsArgs): void {
  for (const [key, v] of prevView) {
    if (v.hidden || !v.box || refs.folds.current.has(key)) continue;
    const now = currView.get(key);
    if (now && !now.hidden) continue;
    const pane = allPanes.find((p) => p.tmuxId === v.pane.tmuxId);
    if (!pane) continue;
    const join = takeIntent(refs, 'join', pane.tmuxId);
    if (join) {
      refs.folds.current.set(key, { pane, fromBox: v.box, toBox: join.tabBox, flipped: false });
    }
  }
}

/**
 * After the commit: each new fold is rewound to the pane's own box with
 * transitions off and let go to its tab's box, and each fold and fade comes
 * off when its transition or animation ends (or a timer, should none run).
 */
export function useGroupMotionCommit(
  refs: GroupMotionRefs,
  containerRef: React.RefObject<HTMLDivElement | null>,
  bumpAnimTick: () => void,
): void {
  useLayoutEffect(() => {
    const container = containerRef.current;
    const root = container ?? document.documentElement;
    const nodeOf = (key: string) =>
      container?.querySelector<HTMLElement>(`[data-pane-key="${key}"]`) ?? null;

    for (const [key, fold] of refs.folds.current) {
      if (fold.flipped) continue;
      fold.flipped = true;
      const node = nodeOf(key);
      if (node) {
        const { left, top, width, height } = node.style;
        node.style.transition = 'none';
        Object.assign(node.style, px(fold.fromBox), { opacity: '1' });
        node.getBoundingClientRect();
        node.style.transition = '';
        Object.assign(node.style, { left, top, width, height, opacity: '' });
      }
      const finish = () => {
        fold.unlisten?.();
        if (fold.timer !== undefined) clearTimeout(fold.timer);
        refs.folds.current.delete(key);
        bumpAnimTick();
      };
      if (node) fold.unlisten = onMorphEnd(node, finish);
      // The fade may outlast the fold (under reduced motion the box lands at once).
      fold.timer = window.setTimeout(
        finish,
        Math.max(
          cssDurationMs(root, '--transition-pane-enter'),
          cssDurationMs(root, '--transition-group-join-fade'),
        ) + ANIM_TIMER_SLACK_MS,
      );
    }

    for (const [key, timer] of refs.switchIns.current) {
      if (timer !== undefined) continue;
      const node = nodeOf(key);
      const finish = () => {
        node?.removeEventListener('animationend', onEnd);
        const t = refs.switchIns.current.get(key);
        if (t !== undefined) clearTimeout(t);
        refs.switchIns.current.delete(key);
        bumpAnimTick();
      };
      const onEnd = (e: AnimationEvent) => {
        if (e.target === node && e.animationName === 'group-switch-in') finish();
      };
      node?.addEventListener('animationend', onEnd);
      refs.switchIns.current.set(
        key,
        window.setTimeout(
          finish,
          cssDurationMs(root, '--transition-group-switch') * 4 + ANIM_TIMER_SLACK_MS,
        ),
      );
    }
  });

  // The Maps are stable: their contents at unmount are what is left to stop.
  useEffect(() => {
    const folds = refs.folds.current;
    const switchIns = refs.switchIns.current;
    return () => {
      for (const fold of folds.values()) {
        if (fold.timer !== undefined) clearTimeout(fold.timer);
        fold.unlisten?.();
      }
      for (const timer of switchIns.values()) if (timer !== undefined) clearTimeout(timer);
    };
  }, [refs.folds, refs.switchIns]);
}

const px = (b: PaneBox) => ({
  left: `${b.left}px`,
  top: `${b.top}px`,
  width: `${b.width}px`,
  height: `${b.height}px`,
});
