/**
 * `ui.defaults.toml` alone, resolved (generated into `defaultLayout.gen.json`
 * and held equal to the Rust copy): what every surface draws before a host
 * has sent a layout, and on a host that has none.
 */

import { EMPTY_UI_LAYOUT, type UiLayout } from './layout';
import defaults from './defaultLayout.gen.json';

export const DEFAULT_UI_LAYOUT = defaults as unknown as UiLayout;

/** The layout a surface reads: the host's, or before it has sent one the shipped defaults. */
export function layoutOrDefaults(layout: UiLayout | undefined): UiLayout {
  if (!layout || layout === EMPTY_UI_LAYOUT || Object.keys(layout.items).length === 0) {
    return DEFAULT_UI_LAYOUT;
  }
  return layout;
}
