# Customization

How the parts of tmuxy around the terminal (menus, status line, top bar, tabs,
pane headers, sidebars) come from config, so you can change them yourself, ask
your agent to, or pack the result as a plugin.

This is the design every piece is built against. The last section says which
pieces exist today. Area ids, item ids, action ids and context keys listed here
join [the plugin API](PLUGIN-API.md) as each one ships: they only grow.

## The model

| Idea | Rule |
| --- | --- |
| Item | One thing tmuxy can draw or run: a button, a status segment, a menu entry, a panel. It has a stable id. |
| Area | A named place that holds an ordered list of item ids. |
| Action | One thing tmuxy can do, with a stable id. An item that does something names an action. It never carries code. |
| Default | Every built-in is an item. How tmuxy looks out of the box is a default config file, nothing more. |
| Host renders | tmuxy draws every item. A plugin supplies data: text, rows, a pane, a sandboxed page. No plugin code runs in the app's own document. |

## The files

| File | Where | Owner | Holds |
| --- | --- | --- | --- |
| `ui.defaults.toml` | data dir | tmuxy, rewritten on every launch | The default layout |
| A plugin's `[ui]` table | its `tmuxy-plugin.toml` | the plugin | The items it adds and where it suggests they go |
| `tmuxy.state.json`, key `ui` | state dir | tmuxy | What you changed from the app (hide, move, reset) |
| `ui.toml` | config dir | you | Your layout. It wins. |

They merge in that order, by id. tmuxy never writes `ui.toml`: what an id says
there is pinned, and the app shows it as "set in ui.toml" instead of changing it.
Scalar settings (theme, opacity, gestures) stay `@tmuxy-*` options in
`tmuxy.conf`. tmux user options are flat strings, a poor fit for ordered lists.

## The shape of a layout

One shape, used by all four layers.

| Table | Key | Type | Meaning |
| --- | --- | --- | --- |
| `areas.<area>` | `items` | list of ids | The whole ordered list. Replaces what lower layers put there. |
| `areas.<area>` | `hide` | list of ids | Removed from the list, whoever added them. |
| `areas.<area>` | `add` | list | Each entry is an id, or a table with `id` and one of `before`, `after` (an id) or `first` (true). An id alone goes last. |
| `items.<id>` | see below | table | Defines an item, or changes keys of one a lower layer defined. |

Merging one area: start from the lowest layer's `items`, apply each layer's
`items` (replace), then `hide`, then `add`. An id that names no item is skipped
and reported by `tmuxy config check`.

### Item keys

| Key | Type | For kinds | Meaning |
| --- | --- | --- | --- |
| `kind` | string | all | `builtin`, `action`, `text`, `exec`, `submenu`, `separator`, `panel` |
| `title` | string | all | Label, tooltip or menu text |
| `icon` | string | all | An icon name from tmuxy's set, or a file in `icons/` of the config dir |
| `when` | string | all | Shown only while the condition holds (below). Empty means always. |
| `hidden` | bool | all | True removes the item from every area |
| `action` | action id | `action`, `text`, `exec` | Run on click or Enter |
| `args` | table | `action`, `text`, `exec` | Arguments for the action, when it takes any |
| `text` | string | `text` | A tmux format string. tmux expands it, in band. `#()` is refused. |
| `exec` | list of strings | `exec`, `panel` | An argv. Never a shell line. |
| `interval` | seconds | `exec`, `panel` | How often to run it again. Default 5, minimum 1. Zero means once. |
| `timeout` | seconds | `exec` | Killed after this. Default 2. |
| `items` | list of ids | `submenu` | The entries of the submenu |
| `view` | string | `panel` | `builtin`, `pane`, `list` or `page` |
| `page` | string | `panel` | For `view = "page"`: an HTML file, opened in the preview sandbox |

A `builtin` item is a component tmuxy ships (the tab list, the session
switcher, the pane tree). Only `core.*` ids can be `builtin`. Its `kind` cannot
be changed, the rest can.

### Ids

| Prefix | Who defines it |
| --- | --- |
| `core.` | tmuxy |
| `<plugin>.` | The plugin of that name. A manifest that defines another prefix is refused. |
| `user.` | You, in `ui.toml` |

Lowercase letters, digits, `.` and `-`.

## Areas

| Area | Where | Takes |
| --- | --- | --- |
| `menu.app` | The app menu, the native menu bar, the phone menu, the palette | `action`, `submenu`, `separator`, `builtin` |
| `menu.pane` | A pane's context menu | same |
| `menu.tab` | A tab's context menu | same |
| `menu.selection` | The menu over selected text | same |
| `status.left`, `status.center`, `status.right` | The status line at the bottom | `builtin`, `action`, `text`, `exec` |
| `topbar.left`, `topbar.actions`, `topbar.right` | The top bar: before the tabs, right after them, and the far end | `builtin`, `action`, `text`, `exec` |
| `tab.left`, `tab.right` | Inside every tab, around its title | `builtin`, `text` |
| `pane-header.left`, `pane-header.right` | Inside every pane header | `builtin`, `action`, `text` |
| `overview.card` | Under each card of the tabs overview | `builtin`, `text` |
| `sidebar.left`, `sidebar.right` | The panels of each sidebar. The first is shown, a switcher picks the others. | `panel` |
| `phone.bottom` | The views of the phone's bottom sheet | `panel`, `builtin` |
| `phone.keys` | The key row on a phone | `action` |

Rules that keep the terminal grid stable:

- Every item in a bar is one row high. An item cannot change a bar's height.
- A bar whose areas are all empty is not drawn, and the terminal gets the row.
- Drag, drop, reorder and gestures belong to the area, not to the items in it.

## Actions

Every menu entry, key hint, palette entry and click names an action id from one
registry in the UI. `tmuxy ui actions` lists them. `tmuxy ui run <action>` runs
one in the app you are attached to, so any tmux key binding can reach it, the
client-only ones too (toggle a sidebar, open the overview, open the palette).

A plugin's `[[actions]]` are actions too: `<plugin>.<id>`.

## Conditions

`when` is a small expression over context keys. Operators: `!`, `&&`, `||`,
`==`, `!=`, `=~` (regex) and parentheses. A bare key is true when it is set and
not empty, `0`, `off` or `false`. An expression that does not parse is false
and is reported.

| Key | Value |
| --- | --- |
| `platform` | `linux`, `macos`, `windows` |
| `desktop`, `web`, `phone` | Which client this is |
| `pane.command`, `pane.path`, `pane.state`, `pane.widget`, `pane.zoomed`, `pane.float` | The pane in scope: the active one, or the one an item is drawn for |
| `tab.active`, `tab.zoomed`, `tab.panes`, `tab.name` | The tab in scope |
| `session.name` | The attached session |
| `sidebar.left.open`, `sidebar.right.open` | Sidebar state |
| `selection` | Text is selected |
| `plugin.<name>` | That plugin is installed |
| `option.<name>` | The value of `@tmuxy-<name>` |

`tmuxy ui context` prints the keys and their values for a pane.

## Dynamic content

| Kind | Who computes it | Refreshed | Output |
| --- | --- | --- | --- |
| `text` | tmux, from a format string, for the pane or tab in scope | With every state update tmuxy already gets | Plain text |
| `exec` | The tmuxy server runs the argv: in the plugin's directory for a plugin, in the config dir for you | On its `interval`, one run at a time, never on the paint path | One line of text, or one JSON object |
| pushed | Anything that calls `tmuxy ui set <item>` | When called | The same fields as flags |

The JSON object of an `exec` item, and the flags of `tmuxy ui set`:

| Field | Meaning |
| --- | --- |
| `text` | What is shown. Empty hides the item. |
| `tooltip` | Shown on hover |
| `class` | One word (`ok`, `warn`, `error`, `busy` or your own), set as a `data-class` attribute for themes |
| `percentage` | 0 to 100, for an item drawn as a meter |

The last value stays until the next one arrives. A run that fails or times out
keeps the last value and is counted in `tmuxy ui explain`.

How each kind runs today:

| Kind | Rule |
| --- | --- |
| `text` | Every client asks tmux once for all its `text` items, in band (`display-message -p` on its control connection, never a subprocess): the status line's and the top bar's for its active pane, a tab's and a card's for every tab, a header's for every pane. It asks again when what it knows of those changes (the tabs, the panes, their programs, titles, sizes or states) and at least every 5 seconds. tmux's `#[...]` style runs are stripped: the item is drawn in the line's own style. |
| `exec` | The server runs it, once per server process for every session it serves, and only while a client is attached. Only an item placed in an area runs. A `user.` item runs in the config dir; a program named with a `/` (`./battery.sh`) is found there. A plugin's runs in its directory, with its environment. |
| pushed | `tmuxy ui set` writes `ui-values.json` in the state dir; every running server reads it within a second and tells its clients. A pushed value for a `text` item wins over tmux's expansion until `--clear`. For an `exec` item the newest value wins: the next run replaces a pushed one. |

A `list` panel reads the same way: its `exec` prints one JSON array of rows,
each with `label`, and optionally `icon`, `description`, `badge`, `action`,
`args` and `children`.

## Trust

- A layout with no `exec` and no `panel` command is data. It cannot run
  anything.
- `ui.toml` is yours, like `tmuxy.conf`: tmuxy runs what it names.
- A plugin's `exec` and panel commands are listed by the install gate, with the
  rest of what the plugin can run ([PLUGINS.md](PLUGINS.md)).
- The client treats every value as untrusted: text is drawn as text, a `class`
  must be a plain word, an icon must resolve to a known icon or a sanitized
  file.
- No plugin script runs in the app's document. A `page` panel runs in the
  preview sandbox ([SECURITY-WIDGETS.md](SECURITY-WIDGETS.md)).

## Errors

- A `ui.toml` that does not parse changes nothing: tmuxy keeps the last good
  layout and shows the error, as it does for `tmuxy.conf`.
- An unknown area, id, kind or key is skipped and reported, with the nearest
  valid name.
- `tmuxy config check` reports all of it, with file and line, and `--json`.

## Commands

| Command | Does |
| --- | --- |
| `tmuxy config check` | Validates `tmuxy.conf`, the `@tmuxy-*` options in it and `ui.toml` |
| `tmuxy ui show` | The resolved layout. `--origin` adds the layer that set each value. |
| `tmuxy ui items` | Every item: id, kind, source, the areas it is in |
| `tmuxy ui actions` | Every action: id, title, key, source |
| `tmuxy ui context` | The context keys and their values |
| `tmuxy ui run <action>` | Runs an action in the attached app |
| `tmuxy ui hide`, `unhide`, `move` | Changes the state layer, like the app's own "Hide". Refused for what `ui.toml` sets. |
| `tmuxy ui reset [area]` | Forgets the state layer, for one area or all |
| `tmuxy ui set <item>` | Pushes a value into a `text` or `exec` item: `--text`, `--tooltip`, `--class`, `--percentage`, or `--clear` |
| `tmuxy ui explain` | Each dynamic item: last value, source, time taken, failures |
| `tmuxy ui schema` | The JSON Schema of a layout file, generated from the code |

Every one takes `--json`.

## Plugins and presets

A plugin's manifest may hold a `[ui]` table in the layout shape: the items it
defines (under its own prefix) and the areas it suggests for them. You can
move or hide them like any other item.

A preset is a whole look to share: a layout file, optionally a theme, and the
plugins it needs. A plugin lists presets in its manifest, `tmuxy preset apply`
shows what would change and writes the state layer, and `tmuxy preset export`
writes a plugin from the layout you have now. [PLUGINS-UI.md](PLUGINS-UI.md)
has the rules and the verbs.

A theme styles items through documented tokens and `data-` attributes. Class
names and the DOM are not API. These attributes are, on every item tmuxy
draws in a bar (the status line, the top bar, a tab, a pane header, an
overview card). A built-in carries them on a wrapper that draws no box, so a
theme reaches its part as a child of it:

| Attribute | Holds |
| --- | --- |
| `data-item` | The item's id (`core.status.host`, `user.battery`) |
| `data-area` | The area it is drawn in (`status.right`) |
| `data-class` | The value's `class`, only when it is one word of `[a-z0-9-]` |

A value's `percentage` is set as the CSS custom property `--item-percentage`
(`0%` to `100%`), for a theme that draws a meter.

## What exists today

| Piece | State |
| --- | --- |
| This design | Written |
| Action registry, `when`, context keys | In the UI. Every menu item, key hint and client key names a `core.*` action, listed in `packages/tmuxy-core/assets/ui-actions.json`. A menu entry's `when` gates it; an action's own `when` in the registry is not applied yet. In the app, `pane.path` is not filled yet, and `option.*` holds only the options the app already reads (theme, theme mode, cursor blink, send ask, transparency, notify). `tmuxy ui actions` lists the actions with their keys, the plugins' too. `tmuxy ui context` prints the keys tmux knows for a pane; the client-only ones (`desktop`, `web`, `phone`, `sidebar.*`, `selection`, `pane.state`, `pane.widget`) are left out. `tmuxy ui run` runs an action in every app attached to the session whose page is showing, through the session's `@tmuxy-focus-request`; an action only a menu surface can run (a dialog, a rename field, a native call) is refused there with a notice. |
| `ui.toml`, the layers, reload, `config check`, schema | Works: the layers merge and reach every client as the `ui-layout` event; `tmuxy ui show`, `items`, `hide`, `unhide`, `move`, `reset`, `schema`. `config check` also checks every `action` ui.toml names against tmuxy's actions and the installed plugins'. |
| Menus as areas | Works. The four menus come from the layout, and so do the native menu bar, the phone menu and the palette, which draw the app menu. Every entry, submenu and separator is a `core.*` item in `ui.defaults.toml` (a separator is an item: one id per place); with no `ui.toml` the menus are what they were. `ui.toml` and the state layer hide, reorder, rename (`title`), gate (`when`) and add entries, separators and submenus; an entry names any action with `args`, a plugin's (`<plugin>.<id>`) included, and the Plugins submenu then leaves that action out. The app menu's Pane and Tab submenus show `menu.pane` and `menu.tab`. Next/Previous and the swaps draw only there, Rename only in a context menu, the platform's own items (macOS Quit, the desktop's Window menu) where they are today. View > Customize Menus hides any entry through the state layer (as `tmuxy ui hide <id>` does) and Reset Menus forgets every change the app made; an entry `ui.toml` sets shows "(set in ui.toml)" there instead. Hiding from the app takes an entry out everywhere it is drawn; `tmuxy ui hide --area` takes a top-level entry out of one menu. |
| Status line areas, `text`, `exec` and pushed items | Works. The line's parts are `core.status.*` items (`hints`, `message`, `inbox`, `host`, `session`) that `ui.defaults.toml` places as before; `ui.toml` and `tmuxy ui hide/move` hide, reorder and move them between the three areas. With all three areas empty the line is not drawn and the terminal gets the row (the command prompt then floats over the last row). An `action` item is a button with its icon and title; it runs what `tmuxy ui run` runs, so an action only a menu can run says so. `text`, `exec` and pushed items work as "How each kind runs today" says, and `tmuxy ui set` and `tmuxy ui explain` exist. A value is drawn as text, with the attributes above. While the prefix or a key table is on, `status.right` is hidden for the longer hints, as before. Not yet: the `percentage` drawn as a meter by tmuxy itself, and tmux's own `status-left`/`status-right`. |
| Top bar, tab, pane header and overview areas | Works. Each part is a `core.*` item `ui.defaults.toml` places as before: `core.topbar.*` (the app menu, the sidebar toggles and titles, tab paging, the latency badge, the new tab and overview buttons), `core.tab.*` (state mark, jump hint, stacked and zoom badges), `core.pane-header.*` (menu, marked flag, minimize, close) and `core.overview.*` (name, close). `ui.toml` and `tmuxy ui hide/move` hide, reorder and move them, and add items: `action` buttons in the top bar and the headers, `text` (and in the top bar `exec` and pushed) values, all with `when`. A `text` item in `tab.*` or `overview.card` is expanded for that tab (its active pane), in `pane-header.*` for that pane, all in the same one query as the status line's, through tmux's `#{W:...}` and `#{P:...}` loops. The tab list stays between `topbar.left` and `topbar.actions` and is not an item; on macOS's desktop app the room for the window's buttons comes first. `overview.card` is the card's caption row, above its picture, where the name and close button have always been. Not yet: the phone's tab strip shows `topbar.actions` only. |
| Sidebar panels | Works. `sidebar.left` and `sidebar.right` hold `panel` items; `ui.defaults.toml` puts `core.panel.tree` (view `builtin`) on the left and `core.panel.shell` (view `pane`, no `exec`: the default shell) on the right, so with no `ui.toml` the columns are what they were. With more than one panel on a side the column's title shows a switcher; `core.sidebar.left.show-panel` and `core.sidebar.right.show-panel` (arg `id`) pick one, remembered on the column's window as `@tmuxy-sidebar-panel` for every client. Every view works: `builtin` (only the tree exists), `list` (rows from an `exec`, run like an `exec` item; click or Enter runs a row's action, the tree's keys move), `pane` (an argv, or the default shell, in a real pane; a hidden one is parked in the stash session and keeps running) and `page` (the HTML file in the preview sandbox, as `tmuxy open` shows it). Not yet: the pick and the parked panes are not saved with a session snapshot, and a panel's program that exits closes its column. See [TMUX-SIDEBAR-PANELS.md](TMUX-SIDEBAR-PANELS.md). |
| Phone areas | Planned. The bottom sheet's views and the key row are still built in. |
| Plugin `[ui]`, presets, theme contract | Works. Each installed plugin's `[ui]` is a layer between the defaults and the state; its `exec` items and `list` panels run in its directory with its environment, and the install gate lists them and the areas it places items in. `tmuxy preset list`, `apply` (with `--dry-run`) and `export`, and `tmuxy plugin new --preset`. `tmuxy plugin check` warns on a theme selector outside the contract ([PLUGIN-API.md](PLUGIN-API.md#themes)). Not yet: a plugin's `pane` and `page` panels; an edit to a linked plugin's `[ui]` shows at the next reload. See [PLUGINS-UI.md](PLUGINS-UI.md). |
| Customize mode in the app | Planned |

Until a row says otherwise, the only ways to change these parts are `custom.css`
and a theme.

## Alternatives considered

- **More `@tmuxy-*` options.** One option per button gives no order and no way
  for a plugin to add an item. Lists packed into option strings lose
  validation and line numbers.
- **Plugins that render their own UI in the app.** It would let a plugin break
  another, or the app, on any refactor, and it puts unreviewed script in the
  document that holds your terminal.
- **Scripted config (Lua, JS).** A callback on the paint path makes typing
  wait for a script. A data file can be checked, diffed, merged by id and
  edited by an agent.
- **Rendering tmux's own status line as the only status model.** tmux formats
  are kept, as the `text` kind. They cannot express clicks on actions, plugin
  items or panels.
