/**
 * Pane mirrors (`@tmuxy-pane-mirror`, docs/TMUX-TAGS.md): a stand-in pane P
 * whose tag names another pane N draws N's screen in its own box, scaled
 * down to fit, and the keys and the mouse it takes go to N. A plugin parks
 * N in a `hidden` window sized as it likes and leaves P in the tab.
 *
 * The scale is applied to the cell, not to the drawing: N's grid is laid out
 * in a smaller font, its cells snapped to whole device pixels like any other
 * grid's (infra/dom/cellMetrics.ts), so text stays as crisp as the dock's.
 * A CSS transform of a full-size grid would resample every glyph.
 */
import type { PaneId } from './ids';

interface MirrorPane {
  readonly tmuxId: PaneId;
  readonly paneMirror?: PaneId | null | undefined;
}

/**
 * The pane `paneId` draws instead of its own screen, or null when it draws
 * itself: its tag is unset, names itself, names a pane the client does not
 * have, or names a pane that is a mirror too (no chains, so no cycles).
 */
export function mirrorSourceOf(
  panes: ReadonlyArray<MirrorPane>,
  paneId: PaneId | null | undefined,
): PaneId | null {
  if (!paneId) return null;
  const source = panes.find((p) => p.tmuxId === paneId)?.paneMirror;
  if (!source || source === paneId) return null;
  const target = panes.find((p) => p.tmuxId === source);
  if (!target || target.paneMirror) return null;
  return source;
}

/** The stand-in that draws `sourceId`, when one does; the first by pane order. */
export function mirrorStandInOf(panes: ReadonlyArray<MirrorPane>, sourceId: PaneId): PaneId | null {
  const standIn = panes.find(
    (p) => p.paneMirror === sourceId && mirrorSourceOf(panes, p.tmuxId) === sourceId,
  );
  return standIn?.tmuxId ?? null;
}

/** Where keys, a paste or copy mode aimed at `paneId` land: its source when it mirrors one. */
export function throughMirror(panes: ReadonlyArray<MirrorPane>, paneId: PaneId): PaneId {
  return mirrorSourceOf(panes, paneId) ?? paneId;
}

interface Grid {
  readonly cols: number;
  readonly rows: number;
}

/**
 * How much smaller the source's cells are drawn: the largest scale at which
 * all of the source's grid fits the slot, never above 1 (a source smaller
 * than its slot is drawn at full size, anchored top-left).
 */
export function mirrorScale(slot: Grid, source: Grid): number {
  if (source.cols <= 0 || source.rows <= 0) return 1;
  return Math.min(1, slot.cols / source.cols, slot.rows / source.rows);
}

export interface MirrorCell {
  /** The font the source's grid is drawn in, in CSS px. */
  readonly fontSize: number;
  /** The cell width, snapped down to a whole device pixel. */
  readonly cellWidth: number;
  /** The letter-spacing that makes a glyph advance by exactly `cellWidth`. */
  readonly cellGap: number;
  /** The row height, in whole CSS pixels. */
  readonly lineHeight: number;
}

/**
 * The cell the source is drawn in at `scale` of the grid's own: its glyph
 * advance scales with the font, and the cell is snapped DOWN to a device
 * pixel and the row down to a pixel, so `source.cols` cells never come out
 * wider than the slot they were scaled to fit.
 */
export function mirrorCell(
  grid: { charWidth: number; charHeight: number; cellGap: number; fontSize: number },
  scale: number,
  devicePixelRatio: number,
): MirrorCell {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (scale >= 1) {
    return {
      fontSize: grid.fontSize,
      cellWidth: grid.charWidth,
      cellGap: grid.cellGap,
      lineHeight: grid.charHeight,
    };
  }
  const advance = (grid.charWidth - grid.cellGap) * scale;
  // A cell too small for one device pixel keeps its unsnapped width: a
  // grid of zero-width cells would draw nothing.
  const snapped = Math.floor(grid.charWidth * scale * dpr) / dpr;
  const cellWidth = snapped > 0 ? snapped : grid.charWidth * scale;
  return {
    fontSize: grid.fontSize * scale,
    cellWidth,
    cellGap: cellWidth - advance,
    lineHeight: Math.max(1, Math.floor(grid.charHeight * scale)),
  };
}

interface Labelled extends MirrorPane {
  readonly command: string;
  readonly title: string;
}

const labelled = new WeakMap<object, { command: string; title: string; pane: object }>();

/**
 * The panes with every stand-in reading as the program it draws: its
 * `command` and `title` are its source's, so its header, its tab's icon, the
 * tree and the hover cards name the program, not the stand-in. The same
 * object comes back for a stand-in whose source's label has not moved, so
 * nothing re-renders for it.
 */
export function withMirrorLabels<P extends Labelled>(panes: ReadonlyArray<P>): P[] {
  return panes.map((pane) => {
    const sourceId = mirrorSourceOf(panes, pane.tmuxId);
    const source = sourceId ? panes.find((p) => p.tmuxId === sourceId) : undefined;
    if (!source) return pane;
    const { command, title } = source;
    if (pane.command === command && pane.title === title) return pane;
    const cached = labelled.get(pane);
    if (cached && cached.command === command && cached.title === title) return cached.pane as P;
    const shown = { ...pane, command, title };
    labelled.set(pane, { command, title, pane: shown });
    return shown;
  });
}
