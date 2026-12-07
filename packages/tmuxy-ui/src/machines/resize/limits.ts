/**
 * The band a divider drag moves, and how far it can be dragged.
 *
 * Dragging one divider moves a BAND of panes: within the two cells of the
 * layout tree the divider separates (`bandScope`), every pane ending on the
 * dragged edge grows or shrinks with it, and every pane starting just past the
 * edge is pushed along and resized the other way; nothing else moves. That rule
 * is what the preview draws (`selectPreviewPanes`), what the model handler
 * waits for before it lets the preview go (`resizePreviewSettled`), and what
 * bounds the drag here.
 *
 * tmux will not shrink a pane below one cell, so a drag that asks for more
 * than the panes on the far side can give up is simply refused — and until it
 * is refused the preview keeps drawing a layout that will never exist: the
 * pane on the near side grows past the pointer while the one across the line
 * bottoms out at one cell, and the two overlap. Clamping the DRAG rather than
 * each pane keeps the whole band consistent, so what is drawn is what tmux
 * will do, and the divider simply stops where tmux would stop it.
 *
 * Everything is computed from the geometry frozen at the start of the drag
 * (`ResizeState.originalGeometry`): tmux's intermediate `%layout-change`
 * events mid-resize are internally inconsistent, and a band or a limit
 * recomputed from them would drift.
 */

import type { ResizeHandle, ResizeLimits, ResizeState, PaneCellBox } from '../types/domain';
import type { PaneId } from '../../domain/ids';
import type { PaneTree } from '../../domain/wire';
import { nearestCells } from '../../domain/cellGeometry';
import { paneBox } from '../../domain/paneGeometry';
import { gridSlack } from '../../domain/paneSlack';

/**
 * The smallest pane tmux will leave behind: one cell on the resized axis.
 * A one-row pane is a real thing in tmuxy — a collapsed row in a stack draws
 * exactly that, its header and nothing else.
 */
export const PANE_MIN_CELLS = 1;

/** No room in either direction: the divider is pinned. */
export const LOCKED_LIMITS: ResizeLimits = { min: 0, max: 0 };

/**
 * Which side of the dragged edge a pane is on: `before` panes end on the edge
 * and grow with a positive delta, `after` panes start just past it and are
 * pushed along and shrunk. "Positive" is the pointer moving right or down. A
 * `w`/`n` handle drags the pane's own leading edge, so there the pane itself
 * is on the `after` side.
 */
export type BandSide = 'before' | 'after';

const isVertical = (handle: ResizeHandle) => handle === 's' || handle === 'n';

/** The coordinate of the edge a handle drags, in cells. */
function draggedEdge(box: PaneCellBox, handle: ResizeHandle): number {
  if (handle === 'e') return box.x + box.width;
  if (handle === 'w') return box.x;
  if (handle === 's') return box.y + box.height;
  return box.y;
}

/** A pane id at a leaf of `tree`, in order. */
function leaves(tree: PaneTree): PaneId[] {
  return typeof tree === 'string' ? [tree] : tree.children.flatMap(leaves);
}

/** The path from `tree` down to the leaf `paneId`, outermost first; empty when it is not there. */
function pathTo(tree: PaneTree, paneId: PaneId): PaneTree[] {
  if (typeof tree === 'string') return tree === paneId ? [tree] : [];
  for (const child of tree.children) {
    const below = pathTo(child, paneId);
    if (below.length > 0) return [tree, ...below];
  }
  return [];
}

/**
 * The panes a drag of `paneId`'s `handle` edge can move: the geometry of the
 * two sibling cells of the window's layout tree whose shared boundary is that
 * edge. tmux resizes along the tree, so only they move. In an even 2×2 grid
 * the right column's top pane ends on the same line as the left column's, yet
 * when the root splits into columns tmux leaves it alone. With no tree known,
 * every pane is in scope and the band is decided by the edge alone.
 */
export function bandScope(
  geometry: Record<PaneId, PaneCellBox>,
  tree: PaneTree | null | undefined,
  paneId: PaneId,
  handle: ResizeHandle,
): Record<PaneId, PaneCellBox> {
  const target = geometry[paneId];
  if (!target || !tree) return geometry;
  const vertical = isVertical(handle);
  const edge = draggedEdge(target, handle);
  // An `e`/`s` handle drags the far edge of the cell before the boundary; a
  // `w`/`n` handle, the near edge of the cell after it.
  const trailing = handle === 'e' || handle === 's';
  const meets = (before: { far: number }, after: { near: number }) =>
    trailing ? before.far === edge && after.near > edge : after.near === edge && before.far < edge;
  const extent = (cell: PaneTree): { near: number; far: number } | null => {
    const boxes = leaves(cell).flatMap((id) => (geometry[id] ? [geometry[id]] : []));
    if (boxes.length === 0) return null;
    return {
      near: Math.min(...boxes.map((b) => (vertical ? b.y : b.x))),
      far: Math.max(...boxes.map((b) => (vertical ? b.y + b.height : b.x + b.width))),
    };
  };
  // Innermost first: the split nearest the pane whose boundary is the edge.
  for (const node of pathTo(tree, paneId).reverse()) {
    if (typeof node === 'string' || node.vertical !== vertical) continue;
    for (let i = 0; i + 1 < node.children.length; i++) {
      const before = extent(node.children[i]);
      const after = extent(node.children[i + 1]);
      if (!before || !after || !meets(before, after)) continue;
      const ids = [...leaves(node.children[i]), ...leaves(node.children[i + 1])];
      return Object.fromEntries(ids.flatMap((id) => (geometry[id] ? [[id, geometry[id]]] : [])));
    }
  }
  return geometry;
}

/** The side of `edge` a pane touches it from, or null for a pane the drag leaves alone. */
export function bandSide(box: PaneCellBox, edge: number, handle: ResizeHandle): BandSide | null {
  const vertical = isVertical(handle);
  const near = vertical ? box.y : box.x;
  const far = near + (vertical ? box.height : box.width);
  // The gap between the two panes is one separator cell in tmux, and two rows
  // in the demo engine (the separator plus the header the next pane draws).
  const gaps = vertical ? [1, 2] : [1];
  if (handle === 'e' || handle === 's') {
    if (far === edge) return 'before';
    return gaps.some((gap) => near === edge + gap) ? 'after' : null;
  }
  if (near === edge) return 'after';
  return gaps.some((gap) => far === edge - gap) ? 'before' : null;
}

/** `box` once the edge it touches on `side` has moved `delta` cells. */
function shifted(
  box: PaneCellBox,
  side: BandSide,
  handle: ResizeHandle,
  delta: number,
): PaneCellBox {
  if (isVertical(handle)) {
    return side === 'before'
      ? { ...box, height: Math.max(PANE_MIN_CELLS, box.height + delta) }
      : { ...box, y: box.y + delta, height: Math.max(PANE_MIN_CELLS, box.height - delta) };
  }
  return side === 'before'
    ? { ...box, width: Math.max(PANE_MIN_CELLS, box.width + delta) }
    : { ...box, x: box.x + delta, width: Math.max(PANE_MIN_CELLS, box.width - delta) };
}

/**
 * The cells a drag has moved its divider: its pixel delta along the handle's
 * axis, held inside the limits. The one number the drawn band, the settled
 * check and the commands all derive from.
 */
export function dragCells(
  resize: Pick<ResizeState, 'handle' | 'pixelDelta' | 'limits' | 'edgeOffsets'>,
  charWidth: number,
  charHeight: number,
): number {
  const px = isVertical(resize.handle) ? resize.pixelDelta.y : resize.pixelDelta.x;
  const offsets = resize.edgeOffsets;
  if (offsets && offsets.length > 0) {
    // The delta whose drawn edge is nearest the pointer.
    let best = 0;
    for (let i = 1; i < offsets.length; i++) {
      if (Math.abs(offsets[i] - px) < Math.abs(offsets[best] - px)) best = i;
    }
    return resize.limits.min + best;
  }
  return clampDelta(
    nearestCells(px, isVertical(resize.handle) ? charHeight : charWidth),
    resize.limits,
  );
}

/**
 * Where the dragged edge is drawn at each delta the limits allow, in pixels
 * from where it starts, under a theme's `padding` (ResizeState.edgeOffsets).
 * The panes on screen take the band's boxes and share the padding again at
 * each step, as the preview draws them; a grid whose padding grows or shrinks
 * is centred again, which moves its left edge by half the change. `layout` is
 * the window's split tree, which the drag leaves as it is. Null with
 * no padding, or when the dragged pane is not on screen.
 */
export function paddedEdgeOffsets(
  visible: ReadonlyArray<PaneCellBox & { tmuxId: PaneId }>,
  band: Record<PaneId, PaneCellBox>,
  paneId: PaneId,
  handle: ResizeHandle,
  limits: ResizeLimits,
  padding: number,
  layout: PaneTree | null,
  charWidth: number,
  charHeight: number,
): number[] | null {
  if (padding <= 0 || !visible.some((p) => p.tmuxId === paneId)) return null;
  const edgeAt = (delta: number): number => {
    const moved = resizedBand(band, paneId, handle, delta);
    const panes = visible.map((p) => (moved[p.tmuxId] ? { ...p, ...moved[p.tmuxId] } : p));
    const slack = gridSlack(panes, padding, layout);
    const pane = panes.find((p) => p.tmuxId === paneId)!;
    const box = paneBox(pane, charWidth, charHeight, -slack.width / 2, 0, slack.panes.get(paneId));
    if (handle === 'e') return box.left + box.width;
    if (handle === 'w') return box.left;
    if (handle === 's') return box.top + box.height;
    return box.top;
  };
  const start = edgeAt(0);
  const offsets: number[] = [];
  for (let delta = limits.min; delta <= limits.max; delta++) offsets.push(edgeAt(delta) - start);
  return offsets;
}

/**
 * The boxes that move once `paneId`'s `handle` edge has travelled `delta`
 * cells, keyed by pane. Panes the drag leaves alone are not listed; nothing is
 * when the pane is not in the geometry, since then there is no edge to drag.
 */
export function resizedBand(
  geometry: Record<PaneId, PaneCellBox>,
  paneId: PaneId,
  handle: ResizeHandle,
  delta: number,
): Record<PaneId, PaneCellBox> {
  const target = geometry[paneId];
  if (!target) return {};
  const edge = draggedEdge(target, handle);
  const band: Record<PaneId, PaneCellBox> = {};
  for (const id of Object.keys(geometry) as PaneId[]) {
    const side = bandSide(geometry[id], edge, handle);
    if (side) band[id] = shifted(geometry[id], side, handle, delta);
  }
  return band;
}

/**
 * How many cells the drag may move, as a signed range around zero.
 *
 * Positive is the pointer moving right (`e`/`w`) or down (`s`/`n`). Both ends
 * are the room the panes being shrunk have left before one of them would hit
 * `PANE_MIN_CELLS`; a band with nothing on one side cannot move that way at
 * all, which is what pins a divider at the edge of the window.
 */
export function resizeLimits(
  geometry: Record<PaneId, PaneCellBox>,
  paneId: PaneId,
  handle: ResizeHandle,
): ResizeLimits {
  const target = geometry[paneId];
  if (!target) return LOCKED_LIMITS;
  const axis = isVertical(handle) ? 'height' : 'width';
  const edge = draggedEdge(target, handle);
  const grows: PaneCellBox[] = [];
  const shrinks: PaneCellBox[] = [];
  for (const box of Object.values(geometry)) {
    const side = bandSide(box, edge, handle);
    if (side === 'before') grows.push(box);
    else if (side === 'after') shrinks.push(box);
  }
  if (grows.length === 0 || shrinks.length === 0) return LOCKED_LIMITS;
  const room = (boxes: PaneCellBox[]) =>
    Math.max(0, Math.min(...boxes.map((b) => b[axis] - PANE_MIN_CELLS)));
  const back = room(grows);
  // `-0` is a real value that compares equal to 0 but does not serialise or
  // print like it; a limit of "no room" should be plain zero.
  return { min: back === 0 ? 0 : -back, max: room(shrinks) };
}

/** Hold a drag delta inside what the layout can give. */
export function clampDelta(delta: number, limits: ResizeLimits | undefined): number {
  if (!limits) return delta;
  return Math.min(limits.max, Math.max(limits.min, delta));
}

/** Whether a divider has nowhere to go, so grabbing it would do nothing. */
export function isLocked(limits: ResizeLimits): boolean {
  return limits.min === 0 && limits.max === 0;
}
