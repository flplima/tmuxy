/** What a motion demo's stage is made of: its named pieces. */

/** The piece of a stage named by its `data-part`. */
export function part(stage: HTMLElement, name: string): HTMLElement {
  const el = stage.querySelector<HTMLElement>(`[data-part="${name}"]`);
  if (!el) throw new Error(`the demo has no part "${name}"`);
  return el;
}
