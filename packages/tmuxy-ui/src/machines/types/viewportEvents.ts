import type { BottomView } from './domain';

/** The app machine's events about the cell, the container and the size this client asks tmux for. */
export type ViewportEvent =
  | {
      type: 'SET_CHAR_SIZE';
      charWidth: number;
      charHeight: number;
      cellGap: number;
      /** The grid's font size when it is not the chrome's (the phone layout). */
      gridFontSize?: number;
    }
  | { type: 'SET_PHONE_LAYOUT'; phone: boolean; landscape: boolean }
  | { type: 'REFIT_GRID' }
  /** A new connection: this client's cell is announced again if it differs. */
  | { type: 'CELL_SIZE_UNCLAIMED' }
  /** A double tap on the phone's terminal: at the point tapped. */
  | { type: 'TOGGLE_PHONE_ZOOM'; x?: number; y?: number }
  /** The bar between the phone's terminal and its bottom view, released. */
  | { type: 'SET_PHONE_SPLIT'; zoom: number; collapsed: boolean }
  | { type: 'SET_PHONE_BOTTOM_VIEW'; view: BottomView }
  /** The phone's bottom view was measured, in the dock's cells. */
  | { type: 'SET_PHONE_DOCK_SIZE'; cols: number; rows: number }
  /** A change about to land must not animate: the next settled update turns animations back on. */
  | { type: 'SUPPRESS_ANIMATIONS' }
  /** The grid is the size this client asked for and settled: layout changes may animate again. */
  | { type: 'ANIMATIONS_SETTLED' }
  /** A size report did not reach the backend (tmuxActor): it is owed again. */
  | { type: 'CLIENT_SIZE_UNREPORTED'; cols: number; rows: number }
  | {
      type: 'SET_TARGET_SIZE';
      cols: number;
      rows: number;
      /** Report it to the backend even if it was reported before: the connection or the size policy is new. */
      resend?: boolean;
    }
  | { type: 'SET_CONTAINER_SIZE'; width: number; height: number }
  /** The theme's `--pane-padding` in pixels, read again once a stylesheet is in. */
  | { type: 'SET_PANE_PADDING'; padding: number }
  | { type: 'OBSERVE_CONTAINER'; element: HTMLElement };
