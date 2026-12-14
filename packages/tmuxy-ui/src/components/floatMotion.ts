/**
 * A float's motion on its box (`.modal-container`), set by FloatPane once
 * React has drawn it: which keyframes of FloatPane.css run
 * (`data-float-motion`), and the boxes a minimize and a restore travel
 * between, as a translate and a scale per axis about the float's centre
 * (`--from-*`, `--to-*`). Read from the screen at the moment the motion
 * starts, so a restore pressed mid-minimize (or the other way) turns back
 * from where the float is drawn, not from where it was going.
 */

import type { FloatMotion } from './floatPresence';
import type { PaneId } from '../domain/ids';

/** Where each minimized float's pill was last drawn, for the float coming back out of it. */
export type PillBoxes = Map<PaneId, DOMRect>;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How a box is drawn against the float's own laid-out box: a translate and a scale per axis. */
interface Fly {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

const STILL: Fly = { x: 0, y: 0, sx: 1, sy: 1 };

/** The animations whose end takes a leaving float off the screen. */
const LEAVING = new Set(['float-leave', 'float-minimize', 'float-fade-out']);

/** The float's box as laid out, with no transform of its own, in the viewport's px. */
function laidOut(el: HTMLElement): Box & { scale: number } {
  const parent = (el.offsetParent as HTMLElement | null) ?? el;
  const r = parent.getBoundingClientRect();
  // The page may be drawn scaled (a story fits the app to its canvas).
  const scale = parent.offsetWidth ? r.width / parent.offsetWidth : 1;
  return {
    left: r.left + el.offsetLeft * scale,
    top: r.top + el.offsetTop * scale,
    width: el.offsetWidth * scale,
    height: el.offsetHeight * scale,
    scale,
  };
}

/** The transform that draws the float, laid out at `laid`, on `box`. */
function flyTo(laid: ReturnType<typeof laidOut>, box: Box): Fly {
  return {
    x: (box.left + box.width / 2 - (laid.left + laid.width / 2)) / laid.scale,
    y: (box.top + box.height / 2 - (laid.top + laid.height / 2)) / laid.scale,
    sx: box.width / laid.width,
    sy: box.height / laid.height,
  };
}

function setFly(el: HTMLElement, end: 'from' | 'to', fly: Fly) {
  el.style.setProperty(`--${end}-x`, `${fly.x}px`);
  el.style.setProperty(`--${end}-y`, `${fly.y}px`);
  el.style.setProperty(`--${end}-sx`, String(fly.sx));
  el.style.setProperty(`--${end}-sy`, String(fly.sy));
}

/**
 * The pill a float parks as: in the status line's slot, or beside its overlay
 * while the line is not drawn (FloatQueue). Looked for in the float's app.
 */
export function pillOf(el: HTMLElement, paneId: string): HTMLElement | null {
  const app = el.closest('.app-container') ?? el.ownerDocument;
  return app.querySelector<HTMLElement>(`[data-float-pill="${CSS.escape(paneId)}"]`);
}

export interface MotionStart {
  el: HTMLElement;
  motion: FloatMotion;
  /** The pill it minimizes into, drawn (hidden) in the same commit. */
  pill: HTMLElement | null;
  /** Where its pill was when a click on it brought the float back. */
  pillBox: Box | null;
  /** Called once a leaving motion has ended, or at once when nothing animates. */
  onLeft: () => void;
}

/**
 * Starts `motion` on the float's box. Returns what stops listening for its
 * end. An opening float plays FloatPane.css's own `float-appear`; a restore
 * with no pill to start from does too.
 */
export function startFloatMotion({ el, motion, pill, pillBox, onLeft }: MotionStart): () => void {
  if (motion === 'appear') return () => {};
  const drawn = el.getBoundingClientRect();
  const opacity = getComputedStyle(el).opacity;
  const turning = el.dataset.floatMotion !== undefined && el.getAnimations().length > 0;
  const laid = laidOut(el);

  if (motion === 'restore') {
    const from = turning ? drawn : pillBox;
    if (!from) return () => {};
    setFly(el, 'from', flyTo(laid, from));
    el.style.setProperty('--from-o', turning ? opacity : '0');
  } else if (motion === 'minimize' && pill) {
    setFly(el, 'from', turning ? flyTo(laid, drawn) : STILL);
    el.style.setProperty('--from-o', turning ? opacity : '1');
    setFly(el, 'to', flyTo(laid, pill.getBoundingClientRect()));
  }
  el.dataset.floatMotion = motion === 'minimize' && !pill ? 'leave' : motion;
  if (motion === 'restore') return () => {};

  const animations = el.getAnimations();
  if (animations.length === 0) {
    onLeft();
    return () => {};
  }
  const ended = (e: AnimationEvent) => {
    if (e.target === el && LEAVING.has(e.animationName)) onLeft();
  };
  el.addEventListener('animationend', ended);
  // Twice its length, in case the end never comes (a tab in the background).
  const lasts = Math.max(...animations.map((a) => Number(a.effect?.getComputedTiming().endTime)));
  // An animation held paused (a check stepping it) is not lost: wait on.
  let fallback = 0;
  const giveUp = () => {
    if (animations.some((a) => a.playState === 'paused'))
      fallback = window.setTimeout(giveUp, lasts);
    else onLeft();
  };
  fallback = window.setTimeout(giveUp, 2 * lasts);
  return () => {
    el.removeEventListener('animationend', ended);
    window.clearTimeout(fallback);
  };
}
