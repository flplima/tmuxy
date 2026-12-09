/**
 * The plain mock of the phone, upright (`styles/phone.css`, App.tsx): the
 * tab strip, then the terminal at the phone's cell (80 columns across the
 * screen, `phoneCell`) with tmux's status line under it and the key row,
 * then the sheet: its handle, the bottom views' tabs and the view in front.
 * Elements and `uiMock.css` only, like the desktop mock, whose pane, status
 * line and tab strip it draws.
 */

import type { CSSProperties, ReactNode } from 'react';
import {
  phoneCell,
  PHONE_COLS,
  PHONE_ROWS,
  PHONE_STATUS_HEIGHT,
} from '../../infra/dom/phoneLayout';
import { PHONE_CONTAINER_PADDING } from '../../constants/layout';
import { DEFAULT_FONT_SIZE } from '../../infra/fontSizeManager';
import {
  MockCursor,
  MockPane,
  MockStatus,
  MockTabStrip,
  NONE,
  useThemeCell,
  type MockScene,
} from './UiMock';
import { useLookClass } from './mockLook';
import './demoMock.css';

/** A phone upright, as wide as a common phone and as tall. */
export const PHONE_SCREEN = { width: 390, height: 844 } as const;

/** The key row's keys, as the default layout has them (`phone.keys`). */
const KEYS = ['esc', 'tab', 'ctrl', 'alt', 'prefix', '⌨', '←', '↑', '↓', '→', '⏎', 'mic'];

/** The sheet's views, as the default layout has them (`phone.bottom`). */
const VIEWS = ['Menu', 'Tree', 'Side pane'];

/** The phone menu's first page: the app menu's submenus (`menu.app`). */
export const MENU_ROOT = ['Pane', 'Tab', 'Session', 'Window', 'View'];

/** A page of the phone menu: its bar (a way back, when it is not the first), its rows. */
export function PhoneMenuPage({
  title,
  back,
  rows,
  name,
  style,
}: {
  title: string;
  back?: string;
  rows: string[];
  name: string;
  style?: CSSProperties;
}) {
  return (
    <div className="uim-phone-menu" data-part={name} style={style}>
      <div className="uim-phone-menu-bar">
        {back && <span className="uim-phone-menu-back">‹ {back}</span>}
        <span className="uim-phone-menu-title">{title}</span>
      </div>
      {rows.map((row) => (
        <div key={row} className="uim-phone-menu-row">
          <span>{row}</span>
          {!back && <span className="uim-phone-menu-chevron">›</span>}
        </div>
      ))}
    </div>
  );
}

/** The phone's cell, from the terminal font's advance: 80 columns across the screen less its padding. */
function usePhoneCell(screenWidth: number) {
  const { cw, gap } = useThemeCell();
  const size = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--tmuxy-font-size'),
  );
  const advancePerPx = (cw - gap) / (size || DEFAULT_FONT_SIZE);
  return phoneCell(screenWidth - 2 * PHONE_CONTAINER_PADDING, advancePerPx);
}

export function PhoneMock({
  scene,
  view = <PhoneMenuPage title="Menu" rows={MENU_ROOT} name="menu" />,
  children,
}: {
  scene: MockScene;
  /** The view in front, in the sheet. */
  view?: ReactNode;
  /** Over the whole screen. */
  children?: ReactNode;
}) {
  const cell = usePhoneCell(PHONE_SCREEN.width);
  const look = useLookClass();
  const terminal = {
    '--tmuxy-font-size': `${cell.fontSize}px`,
    '--tmuxy-small-font-size': `${cell.fontSize * 0.8}px`,
    '--line-height-terminal': `${cell.rowHeight}px`,
    '--ch': `${cell.rowHeight}px`,
    '--cw': `${cell.cellWidth}px`,
    '--cell-gap': `${cell.cellGap}px`,
    '--pane-header-height': `${cell.rowHeight}px`,
    '--phone-pad': `${PHONE_CONTAINER_PADDING}px`,
    '--phone-status': `${PHONE_STATUS_HEIGHT}px`,
  } as CSSProperties;
  const grid = { width: PHONE_COLS * cell.cellWidth, height: PHONE_ROWS * cell.rowHeight };
  return (
    <div className={`uim uim-phone${look}`} data-ui-mock>
      <div className="uim-tabs uim-phone-strip" data-part="strip">
        <MockTabStrip tabs={scene.tabs} />
      </div>
      <div className="uim-phone-top" data-part="top">
        <div className="uim-phone-pty" style={terminal}>
          <div className="uim-phone-grid">
            <div className="uim-grid" style={grid}>
              {scene.panes.map((p) => (
                <MockPane key={p.id} pane={p} slack={NONE} plain />
              ))}
              {scene.panes.map((p) => (
                <MockCursor key={p.id} pane={p} slack={NONE} />
              ))}
            </div>
          </div>
          <div className="uim-phone-status">
            <MockStatus {...scene.status} plain />
          </div>
        </div>
        <div className="uim-keys">
          {KEYS.map((key) => (
            <span key={key} className="uim-key">
              {key}
            </span>
          ))}
        </div>
      </div>
      <div className="uim-phone-lower" data-part="sheet">
        <div className="uim-phone-handle">
          <span />
        </div>
        <div className="uim-phone-views">
          {VIEWS.map((v, i) => (
            <span
              key={v}
              className={i === 0 ? 'uim-phone-view uim-phone-view-on' : 'uim-phone-view'}
            >
              {v}
            </span>
          ))}
        </div>
        <div className="uim-phone-stage">{view}</div>
      </div>
      {children}
    </div>
  );
}
