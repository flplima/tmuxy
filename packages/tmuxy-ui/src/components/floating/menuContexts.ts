import { createContext } from 'react';
import type { SubmenuAim } from './submenuAim';

export interface MenuTreeContextValue {
  /** Scopes outside-click detection: every panel of one menu shares it. */
  rootId: string;
  closeAll: () => void;
}

export const MenuTreeContext = createContext<MenuTreeContextValue | null>(null);

export interface PanelContextValue {
  /** Which submenu of THIS panel is open, by the id its trigger owns. */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** The pointer came onto an entry: `take` runs now, or once it is meant (submenuAim.ts). */
  enter: SubmenuAim['enter'];
}

/** The element id of a submenu's panel, from the id its trigger owns. */
export const submenuDomId = (id: string): string => `floating-submenu-${id}`;

export const PanelContext = createContext<PanelContextValue | null>(null);
