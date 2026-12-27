# The plugin API: themes

Part of [PLUGIN-API.md](PLUGIN-API.md), and held to the same rule: what is
listed here only grows, and `bin/ci/plugin-api.mjs` reads this page's tables
with its parent's.

## Themes

A `[[themes]]` file may rely on the custom properties below, the root's
mode classes, and the attributes tmuxy sets on every item it draws in a bar
(the status line, the top bar, a tab, a pane header, an overview card, the
phone's key row and its sheet's view tabs).
Class names, element names and the DOM are not API: `tmuxy plugin check`
warns (and passes) when a theme's selector names anything else
(`tmuxy_core::plugins::theme_contract`).

| Selector part | Holds |
| --- | --- |
| `:root.theme-dark`, `:root.theme-light` | The mode a theme styles; it sets its tokens here |
| `:root` | Where it declares `--theme-default-mode` |
| `[data-item]` | The item's id (`core.status.host`, `clock.time`). A built-in's sits on a wrapper that draws no box: its part is a child (`[data-item="core.status.host"] > *`). |
| `[data-area]` | The area the item is drawn in (`status.right`) |
| `[data-class]` | The value's `class`, when it is one word of `[a-z0-9-]` |
| `:hover`, `:focus`, `:focus-visible`, `:focus-within`, `:active`, `:first-child`, `:last-child`, `::before`, `::after`, `*`, `:not()`, `:is()`, `:where()`, `:has()` | Combined with the above |

A value's `percentage` is the custom property `--item-percentage` (`0%` to
`100%`) on its item, for a theme that draws a meter.

| Token | Sets |
| --- | --- |
| `--theme-default-mode` | `dark` or `light`: the mode **Auto** draws the theme in, when it has that palette. Declared in a plain, top-level `:root` block, unlike the rest; anything else declares none, and Auto follows the OS. Read from the file, so `@tmuxy-css-*` and `custom.css` do not set it |
| `--term-background`, `--term-foreground` | The terminal's own colors |
| `--term-black`, `--term-red`, `--term-green`, `--term-yellow`, `--term-blue`, `--term-magenta`, `--term-cyan`, `--term-white` | The ANSI palette |
| `--term-bright-black`, `--term-bright-red`, `--term-bright-green`, `--term-bright-yellow`, `--term-bright-blue`, `--term-bright-magenta`, `--term-bright-cyan`, `--term-bright-white` | Its bright half |
| `--cursor-bg`, `--cursor-text`, `--cursor-inactive` | The cursor |
| `--bg-black`, `--bg-dark`, `--bg-dark-alt`, `--bg-medium`, `--bg-highlight`, `--bg-highlight-alt`, `--bg-elevated-alt`, `--window-bg-rgb`, `--tmux-status-bg` | Backgrounds (`--window-bg-rgb` is `r, g, b` for a see-through window) |
| `--text-primary`, `--text-secondary`, `--text-muted`, `--text-subtle`, `--text-quiet`, `--text-dimmed`, `--text-dark`, `--pane-header-text-active`, `--pane-header-text-inactive` | Text (the pane header's: the accent lifted to read on the active ground, and `--text-muted` kept where it reads on the inactive one, by default) |
| `--border-light`, `--border-medium`, `--shadow-sm`, `--shadow-md`, `--shadow-lg` | Edges |
| `--theme-accent`, `--accent-blue-light`, `--accent-blue-bg`, `--accent-blue-bg-hover`, `--accent-blue-bg-active`, `--accent-green`, `--accent-green-bg`, `--accent-orange`, `--error-color`, `--error-light` | Accents and states |
| `--link-color`, `--link-hover`, `--link-active` | Links |
| `--font-mono`, `--font-size-base`, `--font-size-md`, `--font-size-lg` | Type |
| `--window-bg-image`, `--topbar-bg`, `--sidebar-bg` | The window behind the chrome, as background layers over `--window-bg-rgb`; the tab strip's whole background; a sidebar column's, docked or peeking (`transparent` by default: the window shows through) |
| `--sidebar-bold-synthesis` | `none` for a font with no bold of its own, so the browser does not make one up in a sidebar's small text (`auto` by default) |
| `--pane-inset`, `--pane-radius`, `--pane-outline-width`, `--pane-bg-image`, `--pane-shadow`, `--pane-shadow-active`, `--pane-inactive-filter` | A tiled pane as a card: how far it stands in from its cells at the sides and the top, its corners, the 1px outline's width, layers over its surface, its edge as box-shadows (an inset ring draws under the text), and a filter on an inactive pane's text |
| `--pane-header-bg`, `--pane-header-bg-active`, `--pane-header-accent`, `--pane-title-bg`, `--pane-title-align` | A pane header's ground (by default a step lighter than the pane, and visible over a black one; 12% toward black on a light face), the active one's (the accent taken 75% of the way to black), the active header's text (the accent, lifted to read on that ground), a ground behind the title (the active ground in the active header), and where the title sits (`flex-start`, `center`) |
| `--pane-header-pattern`, `--pane-header-pattern-active`, `--pane-header-text-shown` | Background layers over a pane header's ground and over the active one's (`none` by default), and the colour of a group's member shown in a pane without the keyboard (`--pane-header-text-inactive` a step stronger) |
| `--pane-group-pattern-active`, `--pane-group-shown-pattern-active` | A group's header in the active pane: background layers over its strip (the active header's pattern by default) and over the member shown, sized to that member (`none` by default) |
| `--pane-line` | The width of every line in a pane header, its bottom rule and the lines between a group's members: the pane's outline, 1px at least (a device pixel on a phone) |
| `--pane-padding` | Room between a tiled pane's card and its text on every side (`0px` by default). The text keeps its size: the window gives up whole cells for the row and the column with the most panes, a pane with fewer beside it gets the rest, and each pane's text sits centred in its card. A float and a sidebar column's terminal take the same room: their frame grows by it, their cells stay. A phone keeps its 80 × 24 and cuts its cell narrower for it. Not drawn in a grid another client or `@tmuxy-size` sizes |
| `--pane-focus-border` | The active pane's outline: the accent unless a theme sets it (the built-ins step it back toward the panes) |
| `--pane-header-border`, `--pane-header-border-active` | A pane's edge without the keyboard (its outline, and the line along the bottom of its header, `--pane-line` wide, inside its row), and the active header's line: the quiet header text 30% over the header and the active outline's unless a theme sets them |
| `--tab-radius`, `--tab-bg`, `--tab-bg-hover`, `--tab-bg-active`, `--tab-bg-active-hover`, `--tab-text-active`, `--tab-outline-active`, `--tab-shadow-active`, `--tab-add-bg`, `--tab-add-border`, `--tab-add-radius` | The window tabs and the + beside them |
| `--status-bg-image`, `--status-radius`, `--status-inset` | The status line as a band: layers over `--tmux-status-bg`, its corners, how far it stands in from the sides and the bottom |
| `--radius-sm`, `--radius-md`, `--radius-lg` | The chrome's corners by size, square (`0`) by default: small controls, then menus, dialogs, the command palette, toasts, a float and its pill, then the largest surfaces |
| `--tree-row-radius`, `--float-pill-bg`, `--float-pill-shadow` | A sidebar row's band (the tree's, a list's): its corners, `6px` by default; a minimized float's pill in the status line: its ground and its shadow |
| `--mark-input-active`, `--mark-error-active` | The needs-input and error marks on the active ground (the current tab, the active pane header): the marks' own colours unless a theme that fills that ground sets them |
| `--mark-input-header`, `--mark-error-header` | The same two on the active pane header alone: the pair above unless a theme fills the header and not the tab |
| `--pane-header-icon-opacity-active`, `--pane-header-close-opacity-active` | How strong the active pane header's icon and ✕ are (0.7 and 0.5) |
| `--backdrop-bg` | The veil behind a float or a dialog (black at 60% by default) |

The shape tokens are declared by the app's own stylesheet with the plain
look, so a theme sets only the ones it changes. A pane's inset at the sides
stops at its half of the separator column and its header gives the top one
back, so no inset moves the text off its cells.

In `tmuxy.conf`, `@tmuxy-css-<name>` sets the token `--<name>` over any theme.
