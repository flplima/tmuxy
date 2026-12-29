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

const views = new WeakMap<Drawing, LayoutView>();

/** `drawing` as the app reads a layout's view. */
export function viewOfDrawing(drawing: Drawing): LayoutView {
  const known = views.get(drawing);
  if (known) return known;
  const { looks = {}, motion, drags = [], slots = [] } = drawing;
  const drawn = new Map(
    Object.entries(looks).map(([pane, look]) => [idOf(Number(pane)), lookOf(look)]),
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
