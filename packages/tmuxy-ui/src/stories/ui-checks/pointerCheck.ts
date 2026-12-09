/**
 * What the `Every motion` page must hold to besides its timings: every demo
 * a mouse or a finger drives draws a pointer (`pointer.tsx`) that moves
 * during its pass and ends where it began, and no other demo draws one; and
 * the page's layout: each mock narrower than half the page's content, and a
 * proposal's two demos side by side, in step. Read by seeking each demo's
 * loop, never by waiting.
 */

import type { LoopPlayer } from './motionLoop';

/** The pointer's place on the page, read with the loop seeked to `ms` (or to the pass's end). */
function placeAt(player: LoopPlayer, pointer: HTMLElement, ms: number | 'end') {
  if (ms === 'end') player.atPassEnd();
  else player.at(ms);
  const r = pointer.getBoundingClientRect();
  return { x: r.left, y: r.top };
}

const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) > 1;

/**
 * Each demo figure in `root` against what drives it (`data-hand`): a mouse
 * or touch demo draws a pointer, which moves inside its pass and ends where
 * it began; a demo driven by keys or a command draws none.
 */
export function pointersOff(root: HTMLElement, players: Iterable<LoopPlayer>): string[] {
  const byStage = new Map([...players].map((p) => [p.owner, p]));
  return [...root.querySelectorAll<HTMLElement>('[data-motion-demo]')].flatMap((figure) => {
    const name = figure.dataset.motionDemo;
    const pointer = figure.querySelector<HTMLElement>('[data-part="pointer"]');
    if (!figure.dataset.hand)
      return pointer ? [`${name}: draws a pointer, but no hand drives it`] : [];
    if (!pointer) return [`${name}: ${figure.dataset.hand}-driven, but it draws no pointer`];
    const player = byStage.get(figure.querySelector<HTMLElement>('[role=img]'));
    if (!player) return [`${name}: no loop`];
    const start = placeAt(player, pointer, 0);
    const moving = player.segments
      .filter((s) => !s.hold)
      .some((s) =>
        [0.25, 0.5, 0.75, 1].some((f) =>
          apart(start, placeAt(player, pointer, s.start + (s.end - s.start) * f)),
        ),
      );
    const end = placeAt(player, pointer, 'end');
    player.at(0);
    return [
      ...(moving ? [] : [`${name}: its pointer never moves`]),
      ...(apart(start, end)
        ? [
            `${name}: its pointer ends ${Math.round(end.x - start.x)}, ${Math.round(end.y - start.y)}px from where it began`,
          ]
        : []),
    ];
  });
}

/** Each demo's figure narrower than half the content it sits in (`.mp-page`). */
export function widthsOff(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>('[data-motion-demo]')].flatMap((figure) => {
    const page = figure.closest('.mp-page')!.getBoundingClientRect().width;
    const mock = figure.querySelector('[role=img]')!.getBoundingClientRect().width;
    return mock < page / 2
      ? []
      : [
          `${figure.dataset.motionDemo}: its mock is ${Math.round(mock)}px of a ${Math.round(page)}px page`,
        ];
  });
}

/** Each proposal's two demos side by side: one row, App today on the left. */
export function pairsSideBySide(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>('[data-proposal-pair]')].flatMap((pair) => {
    const [now, proposed] = ['now', 'proposed'].map((side) =>
      pair.querySelector(`[data-proposal-side="${side}"] [role=img]`)!.getBoundingClientRect(),
    );
    const name = pair.closest('[data-proposal]')?.getAttribute('data-proposal');
    return Math.abs(now.top - proposed.top) <= 1 && now.right <= proposed.left
      ? []
      : [`${name}: its two demos are not side by side`];
  });
}
