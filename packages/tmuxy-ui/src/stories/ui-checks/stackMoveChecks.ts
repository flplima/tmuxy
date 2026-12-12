/**
 * The stack moves `UI checks/Motion` holds the app to (`StackCardMoves`,
 * `StackRowMoves`), over a recording of real moves (`ui-check-stack-moves`):
 * a folded card dragged by its header up among the cards and let go on the
 * line, through the app's own drag. Every card that moves is held to one
 * timeline: the moved card and the one making room slide on `STACK_SLIDE`,
 * and both halves of a row of two land in the same frame.
 */

import { expect, waitFor } from 'storybook/test';
import { asFixture } from '../fixtures/FixtureAdapter';
import stackMoves from '../fixtures/gen/ui-check-stack-moves.json';
import { paneLocator, type MotionCheck } from './motionCheck';
import { STACK_SLIDE } from './motionReference';
import { reversed, settle } from './paneReferences';

export const STACK_MOVES = asFixture(stackMoves);

export const item = (id: string) =>
  document.querySelector<HTMLElement>(`.pane-layout .pane-layout-item[data-pane-id="${id}"]`);

/** A mouse event where the app's drag reads it, Shift held or not. */
const mouse = (target: EventTarget, type: string, x: number, y: number, shiftKey = false) =>
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === 'mouseup' ? 0 : 1,
      shiftKey,
    }),
  );

/**
 * A point on the layout box of pane `id`, at `fx`, `fy` of it. The frame
 * scales the app, while the drag measures the pointer in the pane area's
 * own pixels from its corner: so the pointer is aimed at the layout box
 * (its `left`, `top`), not at where the scale draws it.
 */
export const onBox = (id: string, fx: number, fy: number, dy = 0) => {
  const el = item(id)!;
  const area = el.closest('.pane-layout')!.getBoundingClientRect();
  const box = el.style;
  return {
    x: area.left + parseFloat(box.left) + parseFloat(box.width) * fx,
    y: area.top + parseFloat(box.top) + parseFloat(box.height) * fy + dy,
  };
};

/**
 * The pane `id` pressed by its header, dragged past the threshold and to
 * `to()`, Shift held when `shift` says, and let go once `cue` shows there.
 */
export const dragTo =
  (id: string, to: () => { x: number; y: number }, cue: string, shift = false) =>
  async () => {
    const head = item(id)!.querySelector<HTMLElement>('.pane-header')!;
    const r = head.getBoundingClientRect();
    const from = { x: r.left + r.width / 4, y: r.top + r.height / 2 };
    mouse(head, 'mousedown', from.x, from.y);
    mouse(head, 'mousemove', from.x, from.y - 12, shift);
    await waitFor(() => expect(document.querySelector('.pane-layout-dragging')).toBeTruthy());
    const at = to();
    mouse(window, 'mousemove', at.x, at.y, shift);
    await waitFor(() => expect(document.querySelector(cue)).toBeTruthy());
    mouse(window, 'mouseup', at.x, at.y, shift);
  };

/** The card of `id` dragged up onto the top edge of the card of `above`, let go on the line. */
const dragOnto = (id: string, above: string) =>
  dragTo(
    id,
    () => {
      const edge = onBox(above, 0, 0, 1);
      return { x: edge.x + 40, y: edge.y };
    },
    '.pane-stack-slot',
  );

/** The cards of `ids` slide from where they were to where the move puts them; the mock moves them back. */
const slide = (label: string, ids: string[], act: () => Promise<void>): MotionCheck => ({
  label,
  ids,
  locate: paneLocator([]),
  act,
  reference: settle(ids, STACK_SLIDE),
  back: {
    label: 'move it back',
    timing: STACK_SLIDE,
    reference: (m, tl, at) => settle(ids, STACK_SLIDE)(reversed(m), tl, at),
  },
});

/** `%2`, the nearest card, up between `%0` and `%1`; `%1` slides down a place. */
export const CARD_MOVE = slide('move the card', ['%2', '%1'], dragOnto('%2', '%1'));

/** The row of `%1 | %4`, dragged by its right half, up between `%0` and `%2`: both halves as one. */
export const ROW_MOVE = slide('move the row', ['%1', '%4', '%2'], dragOnto('%4', '%2'));

/** What a check's stack move sends, as the recording made it. */
export const moveTo = (to: string, pane: string, slot: number) => [
  { match: new RegExp(`tmuxy-stack-move ${pane} ${slot}$`), to },
];
