/**
 * The pointer a demo draws (`pointer.ts` places and moves it): the system's arrow, or
 * the shape the app sets, with a ring where it presses and a Shift key cap;
 * on the phone, a touch dot. Decoration only: `aria-hidden`.
 */

import type { PointerShape } from './pointer';

const ARROW = 'M1 1 L1 15.5 L4.6 12 L7.2 17.6 L9.6 16.5 L7 11 L12 11 Z';
const EW = 'M1 8 L5 4 L5 6.5 L15 6.5 L15 4 L19 8 L15 12 L15 9.5 L5 9.5 L5 12 Z';
const COL =
  'M1 8 L5 4.5 L5 7 L8.5 7 L8.5 2 L11.5 2 L11.5 7 L15 7 L15 4.5 L19 8 L15 11.5 L15 9 L11.5 9 L11.5 14 L8.5 14 L8.5 9 L5 9 L5 11.5 Z';
const FIST = 'M5 7 Q5 5 7 5 L13 5 Q15 5 15 7 L15 12 Q15 17 10 17 Q6 17 5 13 L4 10 Q3.6 8.6 5 8.4 Z';

const PATHS: Record<Exclude<PointerShape, 'touch'>, { d: string; box: string }> = {
  arrow: { d: ARROW, box: '0 0 14 19' },
  'ew-resize': { d: EW, box: '0 0 20 16' },
  'col-resize': { d: COL, box: '0 0 20 16' },
  grabbing: { d: FIST, box: '0 0 20 20' },
};

/** The pointer, its press ring and its Shift cap; placed by `putPointer`, moved by `glide`. */
export function Pointer({ shape }: { shape: PointerShape }) {
  const touch = shape === 'touch';
  const path = touch ? null : PATHS[shape];
  return (
    <div
      className={`uim-pointer uim-pointer-${shape}`}
      data-part="pointer"
      data-pointer={shape}
      aria-hidden="true"
    >
      <span className="uim-press" data-part="press" />
      {path && (
        <svg viewBox={path.box}>
          <path d={path.d} />
        </svg>
      )}
      {!touch && (
        <span className="uim-shift" data-part="shift">
          Shift
        </span>
      )}
    </div>
  );
}
