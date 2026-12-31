/**
 * A tab drawn and dragged as its plugin's layout says. The core asks the
 * layout and checks the answer (`plugins/layouts.rs` in tmuxy-core); it comes
 * with the window as data (`Drawing`), so no plugin code runs here.
 */

import { PaneId } from './ids';
import { STAYS, type LayoutView } from './layoutDrag';
import type { PaneLook } from './paneLook';
import type { Drawing } from './wireDrawing';

const idOf = (pane: number) => PaneId.make(`%${pane}`);

type WireLook = NonNullable<Drawing['looks']>[string];

/** A side the layout has not stood in meets its neighbour, as a pane with no inset does. */
const lookOf = ({ card, inset, ...look }: WireLook): PaneLook => ({
  ...look,
  ...(inset && {
    inset: {
      ...(inset.left > 0 && { left: inset.left }),
      ...(inset.right > 0 && { right: inset.right }),
    },
  }),
  ...(card && { className: 'pane-stack-card' }),
});

/**
 * How many rows of each card show: from its top to the next one's, or to the
 * panes in front of them all. A card that ends before is whole.
 */
function shownOf(looks: NonNullable<Drawing['looks']>): (look: WireLook) => { shown?: number } {
  const tops = Object.values(looks).flatMap(({ card, box, at }) =>
    card && box ? [box.y] : at ? [at.y - 1] : [],
  );
  const front = Math.min(
    ...Object.values(looks).flatMap(({ card, at }) => (!card && at ? [at.y - 1] : [])),
  );
  return ({ card, box }) => {
    if (!card || !box) return {};
    const next = Math.min(front, ...tops.filter((y) => y > box.y));
    const shown = Math.max(0, next - box.y);
    return shown < box.height ? { shown } : {};
  };
}

const views = new WeakMap<Drawing, LayoutView>();

/** `drawing` as the app reads a layout's view. */
export function viewOfDrawing(drawing: Drawing): LayoutView {
  const known = views.get(drawing);
  if (known) return known;
  const { looks = {}, motion, drags = [], slots = [] } = drawing;
  const shown = shownOf(looks);
  const drawn = new Map(
    Object.entries(looks).map(([pane, look]) => [
      idOf(Number(pane)),
      { ...lookOf(look), ...shown(look) },
    ]),
  );
  const dragOf = (dragged: PaneId) => drags.find((d) => d.panes.some((p) => idOf(p) === dragged));
  const view: LayoutView = {
    looks: () => (drawn.size > 0 ? drawn : null),
    ...(motion && {
      motion: { ms: motion.ms, curve: `cubic-bezier(${motion.curve.join(', ')})` },
    }),
    drag: {
      lifts: ({ dragged }) => dragOf(dragged)?.panes.map(idOf) ?? null,
      drop: ({ dragged }, at) => {
        const slot = slots.find(
          ({ over }) =>
            at.x >= over.x - 0.5 &&
            at.x < over.x + over.width + 0.5 &&
            at.y >= over.y &&
            at.y < over.y + over.height,
        );
        if (!slot) return null;
        if (dragOf(dragged)?.not?.includes(slot.place)) return STAYS;
        return { place: slot.place, line: { along: slot.along.map(idOf), edge: slot.edge } };
      },
    },
  };
  views.set(drawing, view);
  return view;
}
