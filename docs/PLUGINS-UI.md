# Plugins in the layout

How a plugin adds items to tmuxy's menus, bars and sidebars, and ships whole
looks as presets. The layout itself (areas, item kinds, the layers) is
[CUSTOMIZATION.md](CUSTOMIZATION.md); the rest of a plugin is
[PLUGINS.md](PLUGINS.md); what a plugin may rely on is
[PLUGIN-API.md](PLUGIN-API.md).

## The `[ui]` table

A manifest's `[ui]` table has the shape of `ui.toml`: `[ui.items."<id>"]`
defines an item, `[ui.areas."<area>"]` places it. It is the plugin's layer
of the layout, between `ui.defaults.toml` and the app's own changes, in
install order (your own plugin first). Every key is checked with its line by
`tmuxy plugin check`.

| Rule | Why |
| --- | --- |
| Every item it defines is `<plugin>.<id>` | One plugin cannot redefine another's items, or tmuxy's |
| An area takes only `add`, and only the plugin's own ids | A plugin suggests where its items go; it never replaces or hides what others placed. A whole list is a preset's. |
| No `builtin` item | Only tmuxy draws built-ins |
| A panel is a `list`, `pane` or `page` | A `list` and a `pane` name their `exec` (a plugin opens no bare shell); a `page` names an `.html` file inside the plugin, and may name its `data` file. No `builtin` panel. |
| An `exec` argv names a program inside the plugin | As every plugin command: resolved and checked at each run, never by a shell |
| An `action` of the plugin's own prefix names one of its `[[actions]]` | A typo fails the check, not a click |

A plugin using `[ui]` sets `min_tmuxy` to the release that reads it: an
older tmuxy refuses the unknown table.

You move or hide a plugin's items like any other: `tmuxy ui hide clock.time`,
or a `hide` in `ui.toml`. Removing the plugin removes its items; a placement
of one in `ui.toml` or the state is then skipped, and `tmuxy config check`
says the plugin is not installed. A plugin that does not run on this
platform has no layer here.

### How its items run

An `exec` item or a `list` panel of a plugin runs like your own (on its
`interval`, one run at a time, only while a client is attached, only when
placed), but in the plugin's directory and with the environment of an
action command ([PLUGIN-API.md](PLUGIN-API.md#the-environment-of-a-command)):
`TMUXY_TARGET_PANE` is empty, and the context has `trigger: "ui"` and
`item`, the item's id. A program that is not a file inside the plugin is
not run, and the server logs why.

### Its `pane` and `page` panels

A `pane` or `page` panel goes in `sidebar.left` or `sidebar.right` like a
`list`, and the column's switcher shows it. Its pane runs `tmuxy ui
panel-run <id>`: the client's command line carries the panel's id and
nothing else. That process reads the plugin's own manifest at every start,
so `ui.toml` cannot change what a plugin panel runs, and a plugin removed
since starts nothing (a restored pick of one included).

| View | What runs in its pane |
| --- | --- |
| `pane` | Its `exec`, as an `exec` item runs (the program a file inside the plugin, symlinks resolved; the plugin's directory and environment), in a terminal of its own |
| `page` | The preview widget on its file, as `tmuxy open` shows a page. The file is checked again at each start: a regular file whose real path stays inside the plugin. |

A `page` panel's `data` key names the JSON file the page takes its data from
([PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#preview-pages)): a path inside
the plugin's state dir (`TMUXY_PLUGIN_STATE_DIR`), by plain names, none
hidden, ending in `.json`. Not beside the page: a plugin's folder is replaced
on every update. The panel opens the page with `--data` on that file. The
state dir and the folders the path names are made first, owner-only, and a
folder that leads out of the state dir stops the start. The file may be
missing: the plugin writes it when it has something to show, and writes it
again to change the page with no reload. Only the plugin's own layer names
a data file: `ui.toml` and a preset's change of someone else's item cannot.

A plugin page is a preview like any other
([SECURITY-WIDGETS.md](SECURITY-WIDGETS.md)): a sandboxed frame with an
opaque origin, no network (no `--net`), resources read only from the
page's own folder, and `tmuxy.emit` to its own pane as its one way out. It
cannot reach the app's document, its API or another pane. A remote URL is
not a page: the contract names an HTML file for `ui.toml` too.

Removing the plugin takes its panels out of the switcher. A column that
showed one shows the side's first panel again, and the panes the removed
panels ran, shown or parked, are killed. A `user.` panel's pane is never
killed this way: an edit of `ui.toml` stops nothing.

A layout is reread when `plugins.json` changes (install, update, remove)
and when your own `tmuxy-plugin.toml` is saved. An edit to a linked
plugin's `[ui]` shows at the next `tmuxy config reload`.

## Presets

A preset is a whole look to share: a layout file inside the plugin and,
optionally, a theme.

| Key of `[[presets]]` | Meaning |
| --- | --- |
| `id` | Unique in the plugin; `tmuxy preset apply <plugin>:<id>` names it |
| `title` | One line, shown by `tmuxy preset list` |
| `file` | A `.toml` file inside the plugin, in the shape of `ui.toml` |
| `theme` | One of the plugin's `[[themes]]` ids, or any theme name (`nord`, `other__night`) |

The plugins a preset places items of go in the manifest's `depends`, so
installing it installs them; `tmuxy plugin check` warns about a preset
that places a plugin it does not depend on.

The file's `areas` may hold any ids, with `items`, `hide` and `add`. An item
it defines (with a `kind`) takes the plugin's prefix and joins the plugin's
layer: defined everywhere, placed only where an applied preset or `[ui]`
puts it. An entry with no `kind` changes keys of an item that exists
(a `title`, `hidden`), anyone's.

### The verbs

| Command | Does |
| --- | --- |
| `tmuxy preset list` | Every preset: tmuxy's own first, then each installed plugin's; plugin, id, title, theme |
| `tmuxy preset apply <plugin>:<id> --dry-run` | Prints each area that would change, what it holds and what it would hold, and the theme |
| `tmuxy preset apply <plugin>:<id>` | The same, then writes the preset as the state layer (what the app's own Hide writes; `tmuxy ui reset` undoes it) and selects the theme |
| `tmuxy preset export <name> [--dir D]` | Writes `tmuxy-<name>/`: the layout you have now, less the defaults, as a preset, with your theme |
| `tmuxy plugin new --preset <name>` | Writes a preset plugin to start from: a layout, a theme and an `exec` item |

tmuxy ships three presets of its own under the name `core`, as if a plugin
called `core` held them: `core:minimal`, `core:tmux-classic` and
`core:cockpit`. They are layout files compiled into tmuxy
(`packages/tmuxy-core/assets/presets/`, `plugins/presets/builtin.rs`), with
no theme and no `exec`, and they place only `core.` items, so they apply with
no plugin installed. The few they need beyond the defaults' placed items
(a clock, a window list, the pane's state and command) are defined, unplaced,
in `ui.defaults.toml`.

Every one takes `--json`.

**Apply** replaces the state layer: the app's earlier changes go. What
`ui.toml` sets is left alone (an area whose list it sets, an id it names),
and so is a theme `tmuxy.conf` sets; the output names each one. The theme
is remembered as the app's own choice and every running app reloads it.

**Export** writes every area whose list differs from what the defaults and
the plugins make, whole, and the keys you changed on other items. Your own
`user.` items become `<name>.` items. An `exec` program that is a file in
your config dir is copied in; any other is wrapped in a script under `bin/`.
A plugin it places items of goes in `depends` when it was installed from a
repository; a linked one is named in a note. The result passes
`tmuxy plugin check`.

## Trust

A preset or `[ui]` with no `exec` item and no `list`, `pane` or `page`
panel is data: it cannot run anything. Those that run are capabilities, so
the install gate lists every one with its argv (`ui runs`: an `exec` item,
a `list` or a `pane` panel), every page a panel shows with its data file (`ui pages`), from
`[ui]` and from every preset file, and every area `[ui]` places items in
(`ui places`). An update that adds or changes one shows it and asks again.

## Held by

`tmuxy_core::plugins` unit tests (`tests_ui.rs`: the rules, the layer in the
merge, a run's directory and environment, apply, export; `tests_ui_panels.rs`:
a `pane` and a `page` panel's rules, their lines, how each starts, a page's
data file in the state dir, and that a removed plugin's starts nothing;
`theme_contract.rs`),
`packages/tmuxy-server/tests/preset_verbs.rs` (the verbs, as the CLI runs
them), `tests/cli/cli-preset.test.js` (the routing),
`tests/16-personalization-plugins.test.js` (a dev-linked plugin's item in
the status line, a preset applied in the app, the plugin removed) and
`tests/16-personalization-plugin-panels.test.js` (its `pane` panel's output
and its page in the right column, the page's data written to the state dir,
the plugin removed).
