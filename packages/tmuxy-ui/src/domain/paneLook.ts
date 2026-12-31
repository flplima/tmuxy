/**
 * How a tab's layout has its panes drawn: for each pane it draws in a way of
 * its own, a look (its box on screen, how far it stands in, how strongly it
 * is drawn, a class). A pane with none is drawn on tmux's cells.
 *
 * A layout's view is pure: tmux's panes and their tree go in, looks come out.
 * The app draws, hit-tests and measures with the box (`paneBox`,
 * `paneBottom`), and moves a pane from one box to the next itself; a layout
 * picks only how long that takes, and its curve.
 */

import type { PaneId } from './ids';

/**
 * Where a pane is drawn, header row included, in cells of the grid on
 * screen: `y` its header's row, fractions of a row allowed, `x` and `width`
 * the columns of its text.
 */
export interface LookBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaneLook {
  /**
   * The cell its text starts on, for a pane only moved: it keeps tmux's size,
   * its dividers and its share of a theme's padding, as any pane does.
   */
  at?: { x: number; y: number };
  /** The box it is drawn in, off tmux's cells. With neither, the pane is where tmux has it. */
  box?: LookBox;
  /**
   * How many rows of `box` show, from its top, when the cards in front of it
   * cover the rest. Left out, all of it does.
   */
  shown?: number;
  /** How far the card stands in from its box, in pixels; a side left out meets its neighbour. */
  inset?: { left?: number; right?: number };
  /** How strongly the pane is drawn, 0 to 1. */
  opacity?: number;
  className?: string;
}

/** How a pane goes from one box to the next: milliseconds, and a CSS easing. */
export interface LayoutMotion {
  ms: number;
  curve: string;
}

/** A pane as tmux reports it, as far as a layout's view reads it. */
export interface LookPane {
  tmuxId: PaneId;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A pane as the screen draws it. */
export type Drawn<P> = P & { look?: PaneLook };

/** Everything a look says, in one fixed order. */
const sayings = ({ at, box, shown, inset, opacity, className }: PaneLook) => [
  ...[at?.x, at?.y],
  ...[box?.x, box?.y, box?.width, box?.height],
  ...[shown, inset?.left, inset?.right, opacity, className],
];

export function sameLook(a: PaneLook, b: PaneLook): boolean {
  const other = sayings(b);
  return a === b || sayings(a).every((value, i) => value === other[i]);
}

/** Each pane as last drawn, by the pane tmux reported: an unchanged pane keeps its identity. */
const drawn = new WeakMap<object, { look: PaneLook; shown: LookPane }>();

/**
 * `pane` with its look. Its `x` and `y` are where its text starts on screen,
 * under its header, so the panes still sort top to bottom.
 */
export function withLook<P extends LookPane>(pane: P, look: PaneLook): Drawn<P> {
  const last = drawn.get(pane);
  if (last && sameLook(last.look, look)) return last.shown as Drawn<P>;
  const { at, ...rest } = look;
  const { x, y } = look.box ? { x: look.box.x, y: look.box.y + 1 } : (at ?? pane);
  const plain = Object.keys(rest).length === 0;
  const shown: Drawn<P> =
    plain && x === pane.x && y === pane.y ? pane : { ...pane, x, y, ...(!plain && { look: rest }) };
  drawn.set(pane, { look, shown });
  return shown;
}

/** A window's panes with the looks its layout gives them, the others unchanged. */
export function withLooks<P extends LookPane>(
  panes: P[],
  looks: ReadonlyMap<PaneId, PaneLook> | null,
): Drawn<P>[] {
  if (!looks) return panes;
  return panes.map((p) => {
    const look = looks.get(p.tmuxId);
    return look ? withLook(p, look) : p;
  });
}

/** A pane drawn in a box of its own, off tmux's cells: no divider runs along it. */
export const hasOwnBox = (pane: { look?: PaneLook }): boolean => pane.look?.box !== undefined;

/** A card that lies behind others, which cover all but its top. */
export const isCovered = (pane: { look?: PaneLook }): boolean => pane.look?.shown !== undefined;

/** The classes a look puts on its pane. */
export function lookClasses({ box, shown, className }: PaneLook): string[] {
  const classes = ['pane-look'];
  // Thinner than its header: only the card's edge shows.
  if (box && (shown ?? box.height) < 1) classes.push('pane-look-edge');
  if (shown !== undefined) classes.push('pane-look-covered');
  // A line of its text would show cut through.
  if (shown !== undefined && shown % 1 !== 0) classes.push('pane-look-cut');
  if (className) classes.push(className);
  return classes;
}

/** What a look sets for styles/pane-look.css, a row being `rowPx`; a side with no inset is left unset. */
export function lookStyle(
  { box, shown, inset, opacity }: PaneLook,
  rowPx: number,
): Record<string, string | number> {
  return {
    ...(box &&
      shown !== undefined && {
        '--look-covered': `${(box.height - shown) * rowPx}px`,
        // A card lower down is in front.
        '--look-depth': Math.round(box.y * 100),
      }),
    ...(inset?.left !== undefined && { '--look-left': `${inset.left}px` }),
    ...(inset?.right !== undefined && { '--look-right': `${inset.right}px` }),
    ...(opacity !== undefined && { '--look-opacity': opacity }),
  };
}

/**
 * The pane area's class and style for its layout's motion
 * (`.pane-layout-own-motion`, styles/pane-look.css); neither without one.
 */
export const layoutMotionProps = (motion: LayoutMotion | undefined) =>
  motion
    ? {
        className: ' pane-layout-own-motion',
        style: { '--layout-motion': `${motion.ms}ms ${motion.curve}` } as Record<string, string>,
      }
    : { className: '', style: undefined };
