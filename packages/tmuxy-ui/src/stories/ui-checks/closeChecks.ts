/**
 * A close held to what it may do where the frame-sampled check
 * (`UI checks/Motion`, ClosePane) cannot reach: a second close mid-fold
 * (CloseInterrupted), stepped by pausing the first's transitions at a point
 * of their timing so what is drawn there is known on any machine; and a
 * close under reduced motion (ReducedMotionClose), where the closed pane's
 * copy only fades where it is.
 */

import { expect, waitFor } from 'storybook/test';
import { TOLERANCE } from './motionCompare';

const BOX = ['left', 'top', 'width', 'height'] as const;
type Box = Record<(typeof BOX)[number], number>;

const paneNode = (layout: HTMLElement, id: string) =>
  layout.querySelector<HTMLElement>(`.pane-layout-item[data-pane-id="${id}"]`);

/** The still copy a close draws of pane `id`. */
export const copyOf = (layout: HTMLElement, id: string) =>
  layout.querySelector<HTMLElement>(`.pane-leaving[data-leaving-pane="${id}"]`);

const transitionsOf = (el: HTMLElement | null, props: readonly string[] = BOX) =>
  (el?.getAnimations() ?? []).filter(
    (a): a is CSSTransition => a instanceof CSSTransition && props.includes(a.transitionProperty),
  );

/** Where `el` is drawn, as its computed style says (in its layout's coordinates). */
const drawn = (el: HTMLElement): Box => {
  const s = getComputedStyle(el);
  return Object.fromEntries(BOX.map((p) => [p, parseFloat(s[p])])) as Box;
};

const fromOf = (a: CSSTransition) =>
  parseFloat(String((a.effect as KeyframeEffect).getKeyframes()[0][a.transitionProperty]));

/** Where `el` is on screen, in `layout`'s coordinates. */
const rectIn = (layout: HTMLElement, el: HTMLElement): Box => {
  const r = el.getBoundingClientRect();
  const l = layout.getBoundingClientRect();
  return { left: r.left - l.left, top: r.top - l.top, width: r.width, height: r.height };
};

const off = (a: Box, b: Box) => BOX.filter((p) => Math.abs(a[p] - b[p]) > TOLERANCE.px);

/**
 * Closes `first`, pauses its fold and the growth of the panes around it
 * `atMs` in, then closes `second` (one of those still growing). Returns what
 * is off: the first copy still drawn once the second close lands, or the
 * second copy not starting where its pane was drawn.
 */
export async function runCloseInterrupt(
  layout: HTMLElement,
  close: (id: string) => void,
  first: string,
  second: string,
  atMs: number,
): Promise<string[]> {
  close(first);
  const paused = await waitFor(
    () => {
      const fold = transitionsOf(copyOf(layout, first), [...BOX, 'opacity']);
      const grow = transitionsOf(paneNode(layout, second));
      expect(fold.length, `${first} is not folding`).toBeGreaterThan(0);
      expect(grow.length, `${second} is not growing into its room`).toBeGreaterThan(0);
      return [...fold, ...grow];
    },
    { timeout: 8000 },
  );
  for (const a of paused) {
    a.pause();
    a.currentTime = atMs;
  }
  const at = drawn(paneNode(layout, second)!);

  // Read on the commit that drops the second pane, not a frame later.
  const seen: string[] = [];
  const observer = new MutationObserver(() => {
    if (paneNode(layout, second) || seen.length > 0) return;
    if (copyOf(layout, first)) seen.push(`${first}'s copy is still drawn once ${second} closes`);
    const copy = copyOf(layout, second);
    if (!copy) {
      seen.push(`${second} closed with no copy drawn`);
      return;
    }
    const start = Object.fromEntries(
      transitionsOf(copy).map((a) => [a.transitionProperty, fromOf(a)]),
    ) as Partial<Box>;
    for (const p of off({ ...at, ...start }, at)) {
      seen.push(`${second}'s copy folds from ${p} ${start[p]}px, drawn at ${at[p]}px`);
    }
    seen.push('');
  });
  observer.observe(layout, { childList: true });
  try {
    close(second);
    await waitFor(() => expect(seen.length).toBeGreaterThan(0), { timeout: 8000 });
  } finally {
    observer.disconnect();
  }
  await waitFor(() => expect(layout.querySelector('.pane-leaving')).toBeNull(), {
    timeout: 8000,
  });
  return seen.filter(Boolean);
}

/**
 * Closes `id` under reduced motion and returns what moved: the copy drawn
 * anywhere but where the pane was, a copy coming back after it faded, or a
 * transition of a box (the copy's or the pane left's) that takes any time.
 */
export async function runReducedClose(
  layout: HTMLElement,
  close: () => void,
  id: string,
  survivor: string,
): Promise<string[]> {
  const start = rectIn(layout, paneNode(layout, id)!);
  const problems: string[] = [];
  const boxTransitions = new Set<CSSTransition>();
  let copySeen = false;
  let lastOpacity = 1;
  const watch = () => {
    const copy = copyOf(layout, id);
    for (const a of transitionsOf(paneNode(layout, survivor))) boxTransitions.add(a);
    if (!copy) return;
    copySeen = true;
    for (const a of transitionsOf(copy)) boxTransitions.add(a);
    const opacity = parseFloat(getComputedStyle(copy).opacity);
    if (opacity > lastOpacity + TOLERANCE.opacity) {
      problems.push(`the copy came back from ${lastOpacity} to ${opacity}`);
    }
    lastOpacity = opacity;
    const now = rectIn(layout, copy);
    for (const p of off(now, start)) problems.push(`the copy's ${p} moved to ${now[p]}px`);
  };
  const observer = new MutationObserver(watch);
  observer.observe(layout, { childList: true, subtree: true, attributes: true });
  let sampling = true;
  const frame = () => {
    watch();
    if (sampling) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  try {
    close();
    await waitFor(
      () => {
        expect(paneNode(layout, id)).toBeNull();
        expect(copySeen, 'no copy of the closed pane was drawn').toBe(true);
        expect(layout.querySelector('.pane-leaving')).toBeNull();
      },
      { timeout: 8000 },
    );
  } finally {
    sampling = false;
    observer.disconnect();
  }
  const glides = [...boxTransitions]
    .filter((a) => Number(a.effect?.getComputedTiming().duration) > 0)
    .map(
      (a) =>
        `a ${a.transitionProperty} transition runs ${a.effect!.getComputedTiming().duration}ms`,
    );
  return [...problems.slice(0, 8), ...glides];
}
