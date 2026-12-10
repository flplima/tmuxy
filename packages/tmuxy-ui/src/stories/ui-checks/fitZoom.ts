/**
 * The zoom that draws a stage as wide as the column it sits in (`MotionDemo`,
 * `StackLook`): CSS `zoom`, which lays the text out again at the larger size.
 */

import { useEffect, useRef, useState } from 'react';

/**
 * How far to zoom a stage to fill the figure's width, followed as the figure
 * resizes; a stage taller than `aspect` times that width (a phone) is drawn
 * that tall instead, and centred.
 */
export function useFitZoom(
  { width, height }: { width: number; height: number },
  aspect = Infinity,
) {
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // A hair under the room, so rounding never makes the page scroll sideways.
  const fill = room ? Math.max(room - 1, 0) : null;
  return { ref, zoom: fill && Math.min(fill / width, (fill * aspect) / height) };
}
