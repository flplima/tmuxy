import type { PaneId } from '../../domain/ids';
/**
 * Telling which geometry changes glide on screen.
 *
 * A resize, a stack navigation and a swap change where the same panes are
 * drawn, and read far better animated: the eye follows a row opening up, or
 * two panes trading places (the focused one is drawn above, so it is the one
 * seen passing). A split or a kill adds or drops a pane, and has its own
 * morph (components/PaneLayoutMorph.ts), so it is not a plain geometry change.
 */

interface Boxed {
  tmuxId: PaneId;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Whether the same panes are present, by id, in both snapshots. */
export function samePanes(prev: readonly Boxed[], next: readonly Boxed[]): boolean {
  if (prev.length !== next.length) return false;
  const ids = new Set(prev.map((p) => p.tmuxId));
  return next.every((p) => ids.has(p.tmuxId));
}

/** Whether any pane present in both snapshots changed its box. */
export function boxesChanged(prev: readonly Boxed[], next: readonly Boxed[]): boolean {
  const before = new Map(prev.map((p) => [p.tmuxId, p]));
  return next.some((p) => {
    const old = before.get(p.tmuxId);
    return (
      old !== undefined &&
      (old.x !== p.x || old.y !== p.y || old.width !== p.width || old.height !== p.height)
    );
  });
}

/**
 * Whether a model update's geometry glides: the same panes in new boxes (a
 * resize, a stack opening a row, a swap), after an update that moved nothing
 * (`quiet`: a burst of updates mid-change is drawn as it comes) and with no
 * resize held under the pointer (`held`: the preview draws that one).
 */
export function animatesGeometry(
  prev: readonly Boxed[],
  next: readonly Boxed[],
  { quiet, held }: { quiet: boolean; held: boolean },
): boolean {
  return quiet && !held && samePanes(prev, next) && boxesChanged(prev, next);
}
