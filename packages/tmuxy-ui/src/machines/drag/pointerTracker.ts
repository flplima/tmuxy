/**
 * The drag's pointer, from press to release: each move with Shift's state,
 * Shift pressed or let go alone as a move where the pointer last was, and
 * the release; touch too, with no Shift.
 */

import { fromCallback } from 'xstate';
import { haptics } from '../../infra/haptics';

export const pointerTracker = fromCallback(({ sendBack }) => {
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
  // WebKit starts a text selection from a press on the chrome, `user-select:
  // none` or not, once the pointer is over a pane's text; the release then
  // copied it over the user's clipboard.
  const onSelectStart = (e: Event) => e.preventDefault();
  document.addEventListener('selectstart', onSelectStart);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('keydown', onShift);
  window.addEventListener('keyup', onShift);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', onTouchEnd);
  window.addEventListener('touchcancel', onTouchEnd);
  return () => {
    document.removeEventListener('selectstart', onSelectStart);
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('keydown', onShift);
    window.removeEventListener('keyup', onShift);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
  };
});
