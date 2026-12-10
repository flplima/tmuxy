/**
 * The split morph's starting box: the split side's edge of the pane that
 * shrank to make room, inferred from pixel-box overlap rather than tmux cell
 * adjacency, so splits from the CLI or another client animate like optimistic
 * local ones.
 */

import type { PaneBox } from '../domain/paneGeometry';

// Share of the new pane's area a split source must overlap, so a pane that
// merely shifted a few pixels is not taken for it.
const MIN_OVERLAP_RATIO = 0.5;

export function rectOverlapArea(a: PaneBox, b: PaneBox): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function boxesEqual(a: PaneBox, b: PaneBox): boolean {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

const centre = (b: PaneBox) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });

/**
 * The box of no width (or no height) on `source`'s edge on the side the new
 * pane went to: the outer edge, where the new pane ends too, so it opens
 * from there while `source` makes room. The side is read from where the new
 * pane sits against `sourceNow`, the source's box after the split.
 */
export function splitEdgeBox(newBox: PaneBox, source: PaneBox, sourceNow: PaneBox): PaneBox {
  const to = centre(newBox);
  const from = centre(sourceNow);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const left = dx > 0 ? source.left + source.width : source.left;
    return { left, top: newBox.top, width: 0, height: newBox.height };
  }
  const top = dy > 0 ? source.top + source.height : source.top;
  return { left: newBox.left, top, width: newBox.width, height: 0 };
}

/**
 * The split side's edge of the pane that shrank to make room (the changed
 * box overlapping the new one most), or null when nothing plausible shrank.
 * `drawn` gives where a pane is drawn when that is not its last box (a morph
 * still in flight), so a second split opens from the edge the eye sees.
 */
export function findEnterFromBox(
  newBox: PaneBox,
  prevBoxes: ReadonlyMap<string, PaneBox>,
  currBoxes: ReadonlyMap<string, PaneBox>,
  drawn: (key: string) => PaneBox | null = () => null,
): PaneBox | null {
  let best: { key: string; prev: PaneBox; curr: PaneBox } | null = null;
  let bestArea = newBox.width * newBox.height * MIN_OVERLAP_RATIO;
  for (const [key, prev] of prevBoxes) {
    const curr = currBoxes.get(key);
    if (!curr || boxesEqual(prev, curr)) continue;
    const area = rectOverlapArea(prev, newBox);
    if (area > bestArea) {
      bestArea = area;
      best = { key, prev, curr };
    }
  }
  if (!best) return null;
  return splitEdgeBox(newBox, drawn(best.key) ?? best.prev, best.curr);
}

/**
 * FLIP a pane from `from` to where React put it: rewind to `from` with
 * transitions off, force a style recalc, then restore React's own inline
 * values, so neither endpoint is painted un-animated and a later re-render
 * just retargets the live transition. `opacity` is where it fades in from;
 * `transition`, when given, stays inline for the glide, over whatever the
 * layout's gates say (the caller clears it once the glide ends).
 */
export function flipFrom(
  node: HTMLElement,
  from: PaneBox,
  opacity?: number,
  transition = '',
): void {
  const saved = {
    left: node.style.left,
    top: node.style.top,
    width: node.style.width,
    height: node.style.height,
  };
  node.style.transition = 'none';
  node.style.left = `${from.left}px`;
  node.style.top = `${from.top}px`;
  node.style.width = `${from.width}px`;
  node.style.height = `${from.height}px`;
  if (opacity !== undefined) node.style.opacity = `${opacity}`;
  node.getBoundingClientRect();
  node.style.transition = transition;
  Object.assign(node.style, saved);
  if (opacity !== undefined) node.style.opacity = '';
}
