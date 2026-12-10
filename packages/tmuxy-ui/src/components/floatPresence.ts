/**
 * Which floats are drawn, and how each moves: the tab's visible floats, and
 * the ones that just left it, kept drawn until their leaving motion ends. A
 * float closed fades out where it was (`leave`); a float minimized shrinks
 * into its pill (`minimize`); a float brought back from its pill grows out
 * of it (`restore`); any other float opens in place (`appear`). A drawer
 * goes at once, and a tab switch drops every leaving float at once: the
 * floats belong to the tab.
 */

import { useCallback, useState } from 'react';
import type { FloatPaneState } from '../machines/types/domain';
import type { PaneId, WindowId } from '../domain/ids';

export type FloatMotion = 'appear' | 'restore' | 'leave' | 'minimize';

export interface ShownFloat {
  float: FloatPaneState;
  /** Its place among the floats, lowest first: a leaving float keeps the one it had. */
  stack: number;
  motion: FloatMotion;
}

export interface FloatPresence {
  visible: FloatPaneState[];
  minimized: FloatPaneState[];
  windowId: WindowId | null;
  leaving: ShownFloat[];
  /** Visible floats that came back out of their pill. */
  restored: PaneId[];
}

export function initialPresence(
  visible: FloatPaneState[],
  minimized: FloatPaneState[],
  windowId: WindowId | null,
): FloatPresence {
  return { visible, minimized, windowId, leaving: [], restored: [] };
}

/** The presence after the tab's floats changed from `prev`'s to these. */
export function nextPresence(
  prev: FloatPresence,
  visible: FloatPaneState[],
  minimized: FloatPaneState[],
  windowId: WindowId | null,
): FloatPresence {
  if (windowId !== prev.windowId) return initialPresence(visible, minimized, windowId);
  const shown = new Set(visible.map((f) => f.paneId));
  const parked = new Set(minimized.map((f) => f.paneId));
  const gone: ShownFloat[] = prev.visible.flatMap((float, i) =>
    shown.has(float.paneId) || float.drawer
      ? []
      : [{ float, stack: 1 + i, motion: parked.has(float.paneId) ? 'minimize' : 'leave' }],
  );
  const wasParked = new Set([
    ...prev.minimized.map((f) => f.paneId),
    ...prev.leaving.filter((l) => l.motion === 'minimize').map((l) => l.float.paneId),
    ...prev.restored,
  ]);
  return {
    visible,
    minimized,
    windowId,
    // A float back on screen stops leaving: a restore mid-minimize turns it round.
    leaving: [...prev.leaving.filter((l) => !shown.has(l.float.paneId)), ...gone],
    restored: visible.filter((f) => wasParked.has(f.paneId)).map((f) => f.paneId),
  };
}

/** Every float to draw: the visible ones, then those still leaving. */
export function shownFloats(p: FloatPresence): ShownFloat[] {
  return [
    ...p.visible.map(
      (float, i): ShownFloat => ({
        float,
        stack: 1 + i,
        motion: p.restored.includes(float.paneId) ? 'restore' : 'appear',
      }),
    ),
    ...p.leaving,
  ];
}

/** The floats still on their way into their pill: their pills wait, hidden, until they land. */
export const arrivingPills = (p: FloatPresence): ReadonlySet<PaneId> =>
  new Set(p.leaving.filter((l) => l.motion === 'minimize').map((l) => l.float.paneId));

/** The presence, kept in step with the tab's floats; `settle` drops a float whose leaving motion ended. */
export function useFloatPresence(
  visible: FloatPaneState[],
  minimized: FloatPaneState[],
  windowId: WindowId | null,
) {
  const [presence, setPresence] = useState(() => initialPresence(visible, minimized, windowId));
  let current = presence;
  if (
    presence.visible !== visible ||
    presence.minimized !== minimized ||
    presence.windowId !== windowId
  ) {
    current = nextPresence(presence, visible, minimized, windowId);
    setPresence(current);
  }
  const settle = useCallback(
    (paneId: PaneId) =>
      setPresence((p) => ({ ...p, leaving: p.leaving.filter((l) => l.float.paneId !== paneId) })),
    [],
  );
  return { presence: current, settle };
}
