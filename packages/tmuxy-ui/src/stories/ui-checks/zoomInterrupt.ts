/**
 * A zoom undone mid-flight, stepped (`UI checks/Motion steps`,
 * ZoomOutInterrupted): the zoom's transitions are paused at a point of their
 * timing, so what is drawn there is known exactly on any machine, then the
 * zoom is undone. Every transition the unzoom starts must turn round from
 * where its element is drawn, with no jump and no wait: the zoomed pane's
 * box from the box it had reached, the covered pane's fade from the opacity
 * it had reached, at once (the 60ms wait of a zoom out is for panes that had
 * gone).
 */

import { expect, waitFor } from 'storybook/test';
import { TOLERANCE } from './motionCompare';

/** The zoomed pane's box props, as its transitions move them. */
const BOX = ['left', 'top', 'width', 'height'] as const;

const paneNode = (id: string) =>
  document.querySelector<HTMLElement>(`.pane-layout-item[data-pane-id="${id}"]`);

const transitionsOf = (el: HTMLElement | null, props: readonly string[]) =>
  (el?.getAnimations() ?? []).filter(
    (a): a is CSSTransition => a instanceof CSSTransition && props.includes(a.transitionProperty),
  );

/** What each pane is drawn as, read off its computed style. */
const drawn = (el: HTMLElement) => {
  const s = getComputedStyle(el);
  return {
    opacity: parseFloat(s.opacity),
    ...Object.fromEntries(BOX.map((p) => [p, parseFloat(s[p])])),
  } as Record<'opacity' | (typeof BOX)[number], number>;
};

const fromOf = (a: CSSTransition) =>
  parseFloat(String((a.effect as KeyframeEffect).getKeyframes()[0][a.transitionProperty]));

/**
 * Zooms `zoomed` with `toggle`, pauses the zoom `atMs` into its clock, undoes
 * it with `toggle`, and returns what is off: a transition that does not start
 * where its pane was drawn, or one that waits.
 */
export async function runZoomInterrupt(
  toggle: () => void,
  zoomed: string,
  other: string,
  atMs: number,
): Promise<string[]> {
  toggle();
  const zoomIn = await waitFor(
    () => {
      const grow = transitionsOf(paneNode(zoomed), BOX);
      const fade = transitionsOf(paneNode(other), ['opacity']);
      expect(grow.length, 'the zoomed pane does not grow').toBeGreaterThan(0);
      expect(fade.length, 'the other pane does not fade').toBeGreaterThan(0);
      return [...grow, ...fade];
    },
    { timeout: 8000 },
  );
  for (const a of zoomIn) {
    a.pause();
    a.currentTime = atMs;
  }
  const grown = drawn(paneNode(zoomed)!);
  const faded = drawn(paneNode(other)!);
  expect(faded.opacity, `${other} is still fading at ${atMs}ms`).toBeGreaterThan(0.02);
  expect(faded.opacity).toBeLessThan(0.98);

  toggle();
  const [box, back] = await waitFor(
    () => {
      const box = transitionsOf(paneNode(zoomed), BOX).filter((a) => !zoomIn.includes(a));
      const back = transitionsOf(paneNode(other), ['opacity']).filter((a) => !zoomIn.includes(a));
      expect(box.length, 'the zoomed pane does not shrink back').toBeGreaterThan(0);
      expect(back.length, 'the other pane does not come back').toBeGreaterThan(0);
      return [box, back];
    },
    { timeout: 8000 },
  );
  const off = [
    ...box
      .filter((a) => Math.abs(fromOf(a) - grown[a.transitionProperty as 'left']) > TOLERANCE.px)
      .map(
        (a) =>
          `${zoomed} ${a.transitionProperty} turns round from ${fromOf(a)}px, drawn at ${grown[a.transitionProperty as 'left']}px`,
      ),
    ...back
      .filter((a) => Math.abs(fromOf(a) - faded.opacity) > TOLERANCE.opacity)
      .map((a) => `${other} opacity comes back from ${fromOf(a)}, drawn at ${faded.opacity}`),
    ...back
      .filter((a) => Number(a.effect!.getTiming().delay) !== 0)
      .map((a) => `${other} waits ${a.effect!.getTiming().delay}ms before it comes back`),
  ];
  for (const a of [...box, ...back]) a.finish();
  return off;
}
