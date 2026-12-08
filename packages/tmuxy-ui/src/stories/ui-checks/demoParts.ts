/** What a motion demo's stage is made of: its named pieces, and where they sit. */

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

/** Where the menu sits on a stage. */
export const MENU_BOX = at(110, 20, 150, 110);
