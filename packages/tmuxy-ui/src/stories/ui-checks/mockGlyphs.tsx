/*
 * The glyphs the mock draws, as the app draws them (`AppMenu`,
 * `SidebarGlyph`, `TabOverviewToggle`, the tab's close from `MenuIcon`):
 * the same paths, restated here so the mock imports no app component.
 */

export const MenuGlyph = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <rect x="2" y="3" width="12" height="1.5" rx="0.5" />
    <rect x="2" y="7.25" width="12" height="1.5" rx="0.5" />
    <rect x="2" y="11.5" width="12" height="1.5" rx="0.5" />
  </svg>
);

export const SidebarGlyph = ({ side }: { side: 'left' | 'right' }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
    <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" strokeWidth="1.3" />
    <rect
      x={side === 'left' ? 2 : 9.5}
      y="2.75"
      width="4.5"
      height="10.5"
      rx="1.5"
      fill="currentColor"
      stroke="none"
    />
  </svg>
);

export const OverviewGlyph = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
    <rect x="2" y="2" width="5" height="5" rx="1" />
    <rect x="9" y="2" width="5" height="5" rx="1" />
    <rect x="2" y="9" width="5" height="5" rx="1" />
    <rect x="9" y="9" width="5" height="5" rx="1" />
  </svg>
);

/** The tab's close: the menus' 16-unit ✕, stroked round. */
export const CloseGlyph = () => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);

/** The pane header's icon: the Nerd Font terminal glyph the app gives a shell. */
export const TERMINAL_GLYPH = '';
