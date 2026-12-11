/**
 * Pane drags. The dragged pane follows the pointer, and swaps with another
 * pane once the pointer rests on it, through a pointer listener spawned while
 * dragging.
 *
 * Dragging up onto the tab strip means something else: the pane leaves this
 * tab. Over another tab it joins that one, over the empty space after the last
 * tab it becomes a tab of its own, and while the pointer is up there no swap
 * runs, because the panes it is passing over are not what the gesture is
 * about. Unlike a swap, which happens the moment the pointer crosses a pane,
 * this one waits for the release: moving a pane between tabs is disruptive
 * enough that passing over a tab on the way somewhere else must not do it.
 *
 * Over a pane header the gesture is about pane groups (see machines/drag/groupDrop):
 * a member moves along its group's order, an ungrouped pane joins the group
 * of the header it is dropped on, and a parked member dragged out by its tab
 * leaves the group. These also wait for the release.
 *
 * With Shift held a drag is about the group anywhere on a pane, never a swap:
 * over another pane it joins that pane's group, and a parked member over a
 * pane leaves beside it on the half under the pointer. Shift is read on every
 * move and on the key itself, so pressing or letting it go mid-drag changes
 * the drop where the pointer rests.
 *
 * A stack's folded card stays where it is, faint, and over its fold area it
 * moves rather than swaps: the slot nearest the pointer, taken on release
 * (machines/drag/stackDrop).
 */

import { setup, assign, sendParent, enqueueActions, fromCallback, raise, cancel } from 'xstate';
import type {
  DragMachineContext,
  DragMachineEvent,
  DragState,
  KeyPressEvent,
} from '../types/domain';
import { DEFAULT_CHAR_WIDTH, DEFAULT_CHAR_HEIGHT } from '../constants';
import { findSwapTarget } from './helpers';
import { tabStripDrop, tabDropOp, sameTabDrop } from './tabStripDrop';
import {
  groupDropAt,
  groupDropOp,
  groupOf,
  headerBands,
  leaveOp,
  sameGroupDrop,
  shiftJoinAt,
  sideOf,
} from './groupDrop';
import { sameSlot, stackMoveOp, stackSlotAt } from './stackDrop';
import { centeringOffset, gridExtent, paneBox } from '../../domain/paneGeometry';
import { NO_SLACK } from '../../domain/paneSlack';
import { TmuxOp } from '../../domain/commands';
import { haptics } from '../../infra/haptics';

/** How long the pointer rests on a pane before the dragged pane swaps with it. */
export const SWAP_DWELL_MS = 250;
const SWAP_DWELL_ID = 'swap-dwell';

export const dragMachine = setup({
  types: {
    context: {} as DragMachineContext,
    events: {} as DragMachineEvent,
  },
  guards: {
    isEscapeKey: ({ event }) => (event as KeyPressEvent).key === 'Escape',
  },
  actions: {
    notifyStateUpdate: sendParent(({ context }) => ({
      type: 'DRAG_STATE_UPDATE' as const,
      drag: context.drag,
    })),
    hapticSwap: () => haptics.trigger('selection'),
  },
  actors: {
    pointerTracker: fromCallback(({ sendBack }) => {
      // Fire start haptic in event handler context (required for navigator.vibrate)
      haptics.trigger('medium');
      // The last place and Shift state, so the key alone can move the drop.
      let last = { clientX: 0, clientY: 0, shift: false };
      let moved = false;
      const report = (clientX: number, clientY: number, shift: boolean) => {
        last = { clientX, clientY, shift };
        moved = true;
        sendBack({ type: 'DRAG_MOVE', ...last });
      };
      const onMove = (e: MouseEvent) => report(e.clientX, e.clientY, e.shiftKey);
      const onShift = (e: KeyboardEvent) => {
        if (e.key !== 'Shift' || !moved || e.shiftKey === last.shift) return;
        report(last.clientX, last.clientY, e.shiftKey);
      };
      const onUp = () => {
        haptics.trigger('success');
        sendBack({ type: 'DRAG_END' });
      };
      const onTouchMove = (e: TouchEvent) => {
        e.preventDefault();
        const t = e.touches[0];
        report(t.clientX, t.clientY, false);
      };
      const onTouchEnd = () => {
        haptics.trigger('success');
        sendBack({ type: 'DRAG_END' });
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      window.addEventListener('keydown', onShift);
      window.addEventListener('keyup', onShift);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchEnd);
      return () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('keydown', onShift);
        window.removeEventListener('keyup', onShift);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
      };
    }),
  },
}).createMachine({
  id: 'drag',
  initial: 'idle',
  context: {
    panes: [],
    charWidth: DEFAULT_CHAR_WIDTH,
    charHeight: DEFAULT_CHAR_HEIGHT,
    containerWidth: 0,
    containerLeft: 0,
    containerTop: 0,
    tabStrip: null,
    paneWindowId: null,
    panesInWindow: 0,
    groups: {},
    slack: NO_SLACK,
    pendingSwap: null,
    drag: null,
  },
  states: {
    idle: {
      on: {
        DRAG_START: {
          target: 'dragging',
          actions: [
            assign(({ event }) => {
              const pane = event.panes.find((p) => p.tmuxId === event.paneId);
              const drag: DragState = {
                draggedPaneId: event.paneId,
                targetPaneId: null,

                startX: event.startX,
                startY: event.startY,
                currentX: event.startX,
                currentY: event.startY,
                origin: centeringOffset(
                  event.containerWidth,
                  gridExtent(event.panes, null, { cols: 0, rows: 0 }).cols * event.charWidth +
                    event.slack.width,
                ),
                area: { left: event.containerLeft, top: event.containerTop },
                originalX: pane?.x ?? 0,
                originalY: pane?.y ?? 0,
                originalWidth: pane?.width ?? 0,
                originalHeight: pane?.height ?? 0,
                ghostX: pane?.x ?? 0,
                ghostY: pane?.y ?? 0,
                ghostWidth: pane?.width ?? 0,
                ghostHeight: pane?.height ?? 0,
                tabDrop: null,
                groupDrop: null,
                memberDrag: event.memberDrag,
                leaveSide: null,
                shift: false,
                stack: event.stack ?? null,
                stackSlot: null,
              };
              return {
                drag,
                pendingSwap: null,
                panes: event.panes,
                groups: event.groups,
                slack: event.slack,
                tabStrip: event.tabStrip,
                paneWindowId: event.paneWindowId,
                panesInWindow: event.panesInWindow,
                charWidth: event.charWidth,
                charHeight: event.charHeight,
                containerWidth: event.containerWidth,
                containerLeft: event.containerLeft,
                containerTop: event.containerTop,
              };
            }),
            'notifyStateUpdate',
          ],
        },
      },
    },

    dragging: {
      invoke: {
        id: 'pointerTracker',
        src: 'pointerTracker',
      },
      on: {
        KEY_PRESS: {
          guard: 'isEscapeKey',
          target: 'idle',
          actions: [assign({ drag: null }), 'notifyStateUpdate'],
        },
        DRAG_MOVE: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            if (!context.drag) return;

            // The pointer has come to rest over something that is not a pane
            // to swap with: a tab, a group's header, the pane a parked member
            // would leave to. No swap is pending or dwelling behind it.
            const restOver = (drag: DragState) => {
              enqueue(assign({ drag }));
              enqueue(cancel(SWAP_DWELL_ID));
              enqueue(assign({ pendingSwap: null }));
              enqueue('notifyStateUpdate');
            };

            const origin = context.drag.origin;
            const shift = event.shift;

            // Use cursor position (container-relative) for hit-testing.
            // This correctly handles dragging large panes onto smaller targets,
            // where the pane center would never enter the target's bounds.
            // Up on the tab strip the gesture is a move between tabs, so
            // nothing in the grid should react to it.
            const found = tabStripDrop(context.tabStrip, event.clientX, event.clientY);
            if (found) {
              // Keep the old object while the answer has not changed: the tab
              // strip re-renders on its identity, and a move that stays over
              // the same tab has nothing new to say.
              const tabDrop = sameTabDrop(found, context.drag.tabDrop)
                ? context.drag.tabDrop
                : found;
              restOver({
                ...context.drag,
                targetPaneId: null,
                tabDrop,
                stackSlot: null,
                groupDrop: null,
                leaveSide: null,
                shift,
                currentX: event.clientX,
                currentY: event.clientY,
              });
              return;
            }

            const cursorContainerX = event.clientX - context.containerLeft;
            const cursorContainerY = event.clientY - context.containerTop;

            const draggedId = context.drag.draggedPaneId;
            const paneUnder = () =>
              findSwapTarget(
                context.panes,
                draggedId,
                cursorContainerX,
                cursorContainerY,
                context.charWidth,
                context.charHeight,
                origin,
                context.slack,
              );

            // Shift held, an on-screen pane joins the pane under the pointer,
            // wherever on it; nothing swaps.
            if (shift && !context.drag.memberDrag) {
              const found = shiftJoinAt(context.groups, draggedId, paneUnder());
              restOver({
                ...context.drag,
                stackSlot: null,
                targetPaneId: null,
                tabDrop: null,
                groupDrop: sameGroupDrop(found, context.drag.groupDrop)
                  ? context.drag.groupDrop
                  : found,
                leaveSide: null,
                shift,
                currentX: event.clientX,
                currentY: event.clientY,
              });
              return;
            }

            // A folded card over its fold area moves to the slot nearest the pointer.
            const stack = context.drag.stack;
            const slot =
              stack &&
              stackSlotAt(
                stack,
                {
                  panes: context.panes,
                  charWidth: context.charWidth,
                  charHeight: context.charHeight,
                  origin,
                  slack: context.slack,
                },
                cursorContainerX,
                cursorContainerY,
              );
            if (slot) {
              restOver({
                ...context.drag,
                stackSlot: sameSlot(slot, context.drag.stackSlot) ? context.drag.stackSlot : slot,
                targetPaneId: null,
                tabDrop: null,
                groupDrop: null,
                shift,
                currentX: event.clientX,
                currentY: event.clientY,
              });
              return;
            }

            // Over a header the gesture is about the group, and nothing swaps.
            const foundGroupDrop = groupDropAt(
              headerBands(
                context.panes,
                context.groups,
                context.charWidth,
                context.charHeight,
                origin,
                context.slack,
              ),
              draggedId,
              groupOf(context.groups, draggedId) !== null,
              cursorContainerX,
              cursorContainerY,
            );
            // Shift held, a parked member's drop is the half of a pane, its header too.
            if (foundGroupDrop && !(shift && context.drag.memberDrag)) {
              const groupDrop = sameGroupDrop(foundGroupDrop, context.drag.groupDrop)
                ? context.drag.groupDrop
                : foundGroupDrop;
              restOver({
                ...context.drag,
                targetPaneId: null,
                tabDrop: null,
                stackSlot: null,
                groupDrop,
                leaveSide: null,
                shift,
                currentX: event.clientX,
                currentY: event.clientY,
              });
              return;
            }

            // A parked member is not on screen to swap: the pane under the
            // pointer is where it would leave its group to, beside it.
            if (context.drag.memberDrag) {
              const target = paneUnder();
              const pane = context.panes.find((p) => p.tmuxId === target);
              const leaveSide = pane
                ? sideOf(
                    paneBox(
                      pane,
                      context.charWidth,
                      context.charHeight,
                      origin.x,
                      origin.y,
                      context.slack.panes.get(pane.tmuxId),
                    ),
                    cursorContainerX,
                    cursorContainerY,
                  )
                : null;
              restOver({
                ...context.drag,
                targetPaneId: pane ? pane.tmuxId : null,
                tabDrop: null,
                groupDrop: null,
                leaveSide,
                shift,
                currentX: event.clientX,
                currentY: event.clientY,
                ghostX: pane?.x ?? context.drag.ghostX,
                ghostY: pane?.y ?? context.drag.ghostY,
                ghostWidth: pane?.width ?? context.drag.ghostWidth,
                ghostHeight: pane?.height ?? context.drag.ghostHeight,
              });
              return;
            }

            const targetPaneId = paneUnder();

            // A pane swaps once the pointer has rested on it for a moment: one
            // the pointer only crosses — on its way to a header above it, say
            // — must not trade places, or the header it was heading for would
            // move out from under it.
            if (targetPaneId !== null && targetPaneId !== context.drag.targetPaneId) {
              if (targetPaneId !== context.pendingSwap) {
                enqueue(cancel(SWAP_DWELL_ID));
                enqueue(
                  raise(
                    { type: 'SWAP_DWELL' as const, paneId: targetPaneId },
                    {
                      delay: SWAP_DWELL_MS,
                      id: SWAP_DWELL_ID,
                    },
                  ),
                );
              }
            } else {
              enqueue(cancel(SWAP_DWELL_ID));
            }

            enqueue(
              assign({
                pendingSwap: targetPaneId !== context.drag.targetPaneId ? targetPaneId : null,
                drag: {
                  ...context.drag,
                  stackSlot: null,
                  // Off every pane, the pane it last swapped with may be
                  // swapped with again when the pointer comes back.
                  targetPaneId: targetPaneId === null ? null : context.drag.targetPaneId,
                  tabDrop: null,
                  groupDrop: null,
                  shift,
                  currentX: event.clientX,
                  currentY: event.clientY,
                },
              }),
            );

            enqueue('notifyStateUpdate');
          }),
        },
        SWAP_DWELL: {
          actions: enqueueActions(({ context, event, enqueue }) => {
            const drag = context.drag;
            if (!drag || context.pendingSwap !== event.paneId) return;
            const targetPane = context.panes.find((p) => p.tmuxId === event.paneId);
            const draggedPane = context.panes.find((p) => p.tmuxId === drag.draggedPaneId);
            if (!targetPane || !draggedPane) return;

            // Optimistic swap: update local pane positions for accurate hit testing
            const box = (p: { x: number; y: number; width: number; height: number }) => ({
              x: p.x,
              y: p.y,
              width: p.width,
              height: p.height,
            });
            const panes = context.panes.map((p) => {
              if (p.tmuxId === drag.draggedPaneId) return { ...p, ...box(targetPane) };
              if (p.tmuxId === targetPane.tmuxId) return { ...p, ...box(draggedPane) };
              return p;
            });
            enqueue(
              sendParent({
                type: 'DISPATCH_OP' as const,
                op: TmuxOp.Swap({
                  sourcePaneId: drag.draggedPaneId,
                  targetPaneId: targetPane.tmuxId,
                  keepFocus: true,
                }),
              }),
            );
            enqueue('hapticSwap');
            enqueue(
              assign({
                panes,
                pendingSwap: null,
                drag: {
                  ...drag,
                  targetPaneId: targetPane.tmuxId,
                  // The ghost marks where the dragged pane now sits.
                  ghostX: targetPane.x,
                  ghostY: targetPane.y,
                  ghostWidth: targetPane.width,
                  ghostHeight: targetPane.height,
                },
              }),
            );
            enqueue('notifyStateUpdate');
          }),
        },
        DRAG_END: {
          target: 'idle',
          actions: enqueueActions(({ context, enqueue }) => {
            // Swaps already happened on hover; a move to another tab or a
            // group change is what the release itself decides.
            const drag = context.drag;
            let op: TmuxOp | null = null;
            if (drag?.stackSlot) {
              op = stackMoveOp(drag.stackSlot, drag.draggedPaneId);
            } else if (drag?.groupDrop) {
              op = groupDropOp(drag.groupDrop, drag.draggedPaneId);
            } else if (drag?.memberDrag && drag.tabDrop) {
              op = leaveOp(drag.draggedPaneId, drag.tabDrop);
            } else if (drag?.memberDrag && drag.targetPaneId && drag.leaveSide) {
              op = leaveOp(drag.draggedPaneId, {
                kind: 'beside',
                paneId: drag.targetPaneId,
                side: drag.leaveSide,
              });
            } else if (drag?.tabDrop) {
              op = tabDropOp(
                drag.tabDrop,
                drag.draggedPaneId,
                context.paneWindowId,
                context.panesInWindow,
              );
            }
            if (op) enqueue(sendParent({ type: 'DISPATCH_OP' as const, op }));
            enqueue(cancel(SWAP_DWELL_ID));
            enqueue(assign({ drag: null }));
            enqueue('notifyStateUpdate');
          }),
        },
      },
    },
  },
});
