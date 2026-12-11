import { useLayoutEffect, useRef } from 'react';
import type { PaneBox } from '../domain/paneGeometry';
import { flipFrom } from './paneTransitions';
import { armMorphFallback, onMorphEnd, type RenderedPaneView } from './PaneLayoutMorph';

/**
 * The dropped pane's glide, inline so no gate of the layout's (a swap's
 * update landing mid-drag) can turn it off: its box on the resize clock, the
 * focus cue as everywhere.
 */
const DROP_GLIDE = [
  ...['left', 'top', 'width', 'height'].map((p) => `${p} var(--transition-pane-size)`),
  'opacity var(--transition-active)',
  'background-color var(--transition-active)',
].join(', ');

/**
 * A dragged pane, let go, glides from where it was drawn under the pointer to
 * its slot (the one a swap on the way gave it), instead of jumping back to a
 * slot first: the drawn box of the last frame of the drag is the FLIP's start.
 * While dragging, the pane is drawn at the slot it started from, moved by the
 * drag's offset. A pane kept in place (a Shift drag, a folded card's) was never
 * drawn under the pointer, so nothing glides.
 */
export function useDropGlide({
  containerRef,
  draggedPaneId,
  keptInPlace,
  dragOffset,
  currView,
  paneKeyOverrides,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  draggedPaneId: string | null;
  keptInPlace: boolean;
  dragOffset: { x: number; y: number };
  currView: Map<string, RenderedPaneView>;
  paneKeyOverrides: Readonly<Record<string, string>>;
}): void {
  const drawnRef = useRef<{ key: string; box: PaneBox } | null>(null);
  useLayoutEffect(() => {
    const last = drawnRef.current;
    if (draggedPaneId) {
      const key = paneKeyOverrides[draggedPaneId] ?? draggedPaneId;
      const box = currView.get(key)?.box;
      drawnRef.current =
        box && !keptInPlace
          ? { key, box: { ...box, left: box.left + dragOffset.x, top: box.top + dragOffset.y } }
          : null;
      return;
    }
    drawnRef.current = null;
    if (!last || !currView.get(last.key)?.box) return;
    const node = containerRef.current?.querySelector<HTMLElement>(`[data-pane-key="${last.key}"]`);
    if (!node) return;
    flipFrom(node, last.box, undefined, DROP_GLIDE);
    const glide: { timer?: number; unlisten?: () => void } = {};
    const landed = () => {
      glide.unlisten?.();
      clearTimeout(glide.timer);
      node.style.transition = '';
    };
    glide.unlisten = onMorphEnd(node, landed);
    armMorphFallback(glide, node, node, landed);
  });
}
