/**
 * Small plain pieces (`uiMock.css`) the motion demos are staged with, in the
 * fonts and sizes of the whole mock: a pane's header and text, a tab with its
 * number and close, a menu as the app's floating menu.
 */

import type { CSSProperties } from 'react';
import { at, MENU_BOX } from './demoParts';
import { CloseGlyph, TERMINAL_GLYPH } from './mockGlyphs';

/** A small pane: a header and a line of text, active or not. */
export const MiniPane = ({
  name,
  on,
  box,
  text = '$ ',
}: {
  name: string;
  on?: boolean;
  box: ReturnType<typeof at>;
  text?: string;
}) => (
  <div className={on ? 'uim-mini-pane uim-mini-on' : 'uim-mini-pane'} data-part={name} style={box}>
    <div className="uim-mini-head">
      <span className="uim-mini-icon">{TERMINAL_GLYPH}</span>
      bash
    </div>
    <div className="uim-mini-text" data-part={`${name}-text`}>
      {text}
    </div>
  </div>
);

/** A tab strip of three tabs, the first one active. */
export const Tabs = () => (
  <div className="uim-tabs uim-piece" style={{ left: 0, right: 0, top: 0 }}>
    {['alpha', 'bravo', 'charlie'].map((tab, i) => (
      <span key={tab} className={i === 0 ? 'uim-tab uim-tab-on' : 'uim-tab'} data-part={tab}>
        <span className="uim-tab-n">{'➊➋➌'[i]}</span>
        <span className="uim-tab-name">{tab}</span>
        <span className="uim-tab-x">
          <span>
            <CloseGlyph />
          </span>
        </span>
      </span>
    ))}
  </div>
);

/** A menu of four items, or of `items`; `name` is its part, `style` adds to its box. */
export function Menu({
  name = 'menu',
  items = ['Split right', 'Split down', 'Zoom', 'Close'],
  style,
}: {
  name?: string;
  items?: string[];
  style?: CSSProperties;
}) {
  return (
    <div className="uim-piece uim-menu-list" data-part={name} style={{ ...MENU_BOX, ...style }}>
      {items.map((item) => (
        <div key={item} className="uim-menu-item">
          {item}
        </div>
      ))}
    </div>
  );
}
