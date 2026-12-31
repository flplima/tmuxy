/**
 * Keeps a page from taking the keyboard.
 *
 * Script in a frame may focus itself with no gesture, and every key the user
 * then types for another pane goes to the page. No attribute of the frame
 * stops it (`inert`, a hidden frame and a permissions policy all let it
 * through in Chrome), so the app takes the keyboard back.
 *
 * A frame may hold the keyboard when the user pressed in it, which its bridge
 * says (`pressed`), or while its pane holds the keyboard (`active`), unless
 *
 * - its last chord went to the app (`released`): the chord's next key is the
 *   app's too, until a press or until the pane is come back to;
 * - it took the keyboard from a field of the app's, such as the palette's.
 *
 * Any other focus is a grab. The keyboard goes back where it was, and a page
 * that grabs `MAX_GRABS` times with no press between them is unloaded
 * (`onStop`), since each grab may read a key before it is undone.
 */

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { getMobileInput } from '../../../infra/dom/mobileKeyboard';

/** Grabs a page is allowed before it is unloaded. */
export const MAX_GRABS = 3;

/**
 * How long a focus waits for the press it may have come with. Refusing a
 * click's own focus costs the page the field that was clicked, even when the
 * keyboard is handed back.
 */
const PRESS_GRACE_MS = 60;

/** How long after a chord went to the app a focus is refused with no wait: its next key is due. */
const CHORD_MS = 1000;

/** How long a press counts before its pane has to hold the keyboard. */
const PRESS_HOLDS_MS = 2000;

/** How late a press may arrive and still get back the focus it came with. */
const HAND_BACK_MS = 500;

/** How long after a key typed in the app its next key is due. */
const TYPING_MS = 1000;

/** How often a focus no event told of (taken while the window was away) is looked for. */
const LOOK_EVERY_MS = 50;

const isAppField = (el: Element | null) =>
  el !== null && el !== getMobileInput() && el.matches('input, textarea, [contenteditable]');

export interface PageFocusGuard {
  /** The user pressed in `frame`. */
  pressed: (frame: HTMLIFrameElement) => void;
  /** A chord pressed in the page went to the app, and the keyboard with it. */
  released: () => void;
}

interface FrameFocusRules {
  framesRef: RefObject<Map<string, HTMLIFrameElement>>;
  /** How long to wait before judging the focus that just landed in a frame. */
  wait: (frame: HTMLIFrameElement) => number;
  /** Whether a frame may hold the focus it took from `takenFrom` (null: not known). */
  mayHold: (takenFrom: HTMLElement | null) => boolean;
  /** A frame took the focus and it was taken back. */
  onGrab: (token: string, frame: HTMLIFrameElement) => void;
}

/** Watches for focus landing in a frame, and gives back what a frame may not hold. Returns its undo. */
function watchFrameFocus({ framesRef, wait, mayHold, onGrab }: FrameFocusRules): () => void {
  /** What lost the focus in this task: a frame that takes it blurs the window next. */
  let losing: HTMLElement | null = null;
  let takenFrom: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const holder = () =>
    [...framesRef.current].find(([, frame]) => frame === document.activeElement) ?? null;

  const check = () => {
    timer = undefined;
    // The window also blurs when the user goes to another app or tab.
    if (!document.hasFocus()) return;
    const held = holder();
    if (!held || mayHold(takenFrom)) return;
    const [token, frame] = held;
    if (takenFrom?.isConnected) takenFrom.focus({ preventScroll: true });
    if (document.activeElement === frame) frame.blur();
    onGrab(token, frame);
  };
  // Never judged at once: focus is still on its way, and a blur made now is lost.
  const look = () => {
    const held = holder();
    if (held && timer === undefined) timer = setTimeout(check, wait(held[1]));
  };
  const onFocusOut = (e: FocusEvent) => {
    losing = e.target as HTMLElement;
    setTimeout(() => (losing = null));
  };
  const onBlur = () => {
    if (!holder()) return;
    takenFrom = losing;
    look();
  };
  document.addEventListener('focusout', onFocusOut, true);
  window.addEventListener('blur', onBlur);
  const every = setInterval(look, LOOK_EVERY_MS);
  return () => {
    document.removeEventListener('focusout', onFocusOut, true);
    window.removeEventListener('blur', onBlur);
    clearInterval(every);
    clearTimeout(timer);
  };
}

export function usePageFocusGuard(
  framesRef: RefObject<Map<string, HTMLIFrameElement>>,
  active: boolean,
  onStop: (token: string) => void,
): PageFocusGuard {
  const activeRef = useRef(active);
  activeRef.current = active;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;
  const pressedAt = useRef(Number.NEGATIVE_INFINITY);
  const appHasIt = useRef(false);
  const releasedAt = useRef(Number.NEGATIVE_INFINITY);
  const grabs = useRef(new WeakMap<HTMLIFrameElement, number>());
  const typedAt = useRef(Number.NEGATIVE_INFINITY);
  const lastGrab = useRef<{ frame: HTMLIFrameElement; at: number } | null>(null);

  useEffect(
    () =>
      watchFrameFocus({
        framesRef,
        // A key is due in the app, so the page would read it: while the user
        // types there and has no pointer over the page to press it with. A
        // tap has none either, and is handed its focus back (`pressed`).
        wait: (frame) =>
          (appHasIt.current && performance.now() - releasedAt.current < CHORD_MS) ||
          (performance.now() - typedAt.current < TYPING_MS && !frame.matches(':hover'))
            ? 0
            : PRESS_GRACE_MS,
        mayHold: (takenFrom) =>
          performance.now() - pressedAt.current <= PRESS_HOLDS_MS ||
          (activeRef.current && !appHasIt.current && !isAppField(takenFrom)),
        onGrab: (token, frame) => {
          const count = (grabs.current.get(frame) ?? 0) + 1;
          grabs.current.set(frame, count);
          lastGrab.current = { frame, at: performance.now() };
          if (count >= MAX_GRABS) onStopRef.current(token);
        },
      }),
    [framesRef],
  );

  // Keys pressed in a frame are its own: the app's window hears only the app's.
  useEffect(() => {
    const onKey = () => (typedAt.current = performance.now());
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // The keyboard leaves the page with its pane, and comes back clean.
  useEffect(() => {
    if (!active) return;
    appHasIt.current = false;
    const frames = framesRef.current;
    return () => {
      pressedAt.current = Number.NEGATIVE_INFINITY;
      for (const frame of frames.values()) {
        if (frame === document.activeElement) frame.blur();
      }
    };
  }, [active, framesRef]);

  const released = useCallback(() => {
    appHasIt.current = true;
    releasedAt.current = performance.now();
    pressedAt.current = Number.NEGATIVE_INFINITY;
  }, []);
  const pressed = useCallback((frame: HTMLIFrameElement) => {
    appHasIt.current = false;
    pressedAt.current = performance.now();
    grabs.current.delete(frame);
    const last = lastGrab.current;
    lastGrab.current = null;
    if (last?.frame !== frame || pressedAt.current - last.at > HAND_BACK_MS) return;
    // Only if the press's own focus was the one refused. Focusing a frame that
    // has the keyboard, or is about to, takes it off the field just clicked.
    setTimeout(() => {
      if (frame.isConnected && document.activeElement !== frame) frame.focus();
    }, PRESS_GRACE_MS);
  }, []);
  return useMemo(() => ({ pressed, released }), [pressed, released]);
}
