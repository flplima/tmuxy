import type { TmuxPane } from '../domain/client';
import { paneBox, type GridOffset } from '../domain/paneGeometry';
import type { GridSlack } from '../domain/paneSlack';

/** A pane's box as the cues draw it, with its share of the padding unless `withSlack` is false. */
export const cueBoxer =
  (charWidth: number, charHeight: number, origin: GridOffset, slack: GridSlack) =>
  (pane: TmuxPane, withSlack = true) =>
    paneBox(
      pane,
      charWidth,
      charHeight,
      origin.x,
      origin.y,
      withSlack ? slack.panes.get(pane.tmuxId) : undefined,
    );
