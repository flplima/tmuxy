/** What a motion demo is made of: a build over a stage, and the stage's named pieces. */

import type { Timeline } from 'animejs';

/** Writes the motion into `tl`, over the pieces in `stage`. */
export type Build = (stage: HTMLElement, tl: Timeline) => void;

/** The piece of a stage named by its `data-part`. */
export function part(stage: HTMLElement, name: string): HTMLElement {
  const el = stage.querySelector<HTMLElement>(`[data-part="${name}"]`);
  if (!el) throw new Error(`the demo has no part "${name}"`);
  return el;
}

/** A piece's box in its stage, in px. */
export const at = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
});
