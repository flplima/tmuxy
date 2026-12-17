# The plugin API

What a plugin may rely on from tmuxy. Everything else is internal and may
change in any release.

tmuxy is under active development and breaks its own internals freely
(AGENTS.md); this surface is the exception. **Removing or changing anything
listed here needs `api = 2`** in the manifests that use it. **Adding to it**
(a new variable, a new verb, a new JSON field) is allowed in any release, and
a plugin that needs the addition says so with `min_tmuxy`.

The policy step holds this: `bin/ci/plugin-api.mjs` reads the surface from
the code and from this page's tables into `bin/ci/plugin-api.snapshot.json`,
and a change that removes or alters an entry fails unless the API version
moves. Record an addition with `node bin/ci/plugin-api.mjs --update`.

## The manifest

`[plugin] api = 1`, and the schema in [PLUGINS.md](PLUGINS.md#the-manifest).
A tmuxy refuses a manifest whose `api` it does not implement, and one whose
`min_tmuxy` is newer than itself. `[ui]` and `[[presets]]`
([PLUGINS-UI.md](PLUGINS-UI.md)) are additions: a plugin using them sets
`min_tmuxy`. Their area ids, item keys and kinds are the ones
[CUSTOMIZATION.md](CUSTOMIZATION.md) lists, and only grow.

## The environment of a command

Every action command gets:

| Variable | Value |
| --- | --- |
| `TMUXY_PLUGIN_NAME` | The plugin's name. |
| `TMUXY_PLUGIN_DIR` | The plugin's directory, which is also the working directory of an action command. Read-only by convention: an update replaces it. |
| `TMUXY_PLUGIN_CONFIG_DIR` | `<config_dir>/plugins/<name>/`, owner-only: settings and credentials, kept across updates. |
| `TMUXY_PLUGIN_STATE_DIR` | `<state_dir>/plugins/<name>.state/`, owner-only: caches. tmuxy writes the plugin's `log` here. |
| `TMUXY_TARGET_PANE` | The pane the action is about (`%N`), which is not the pane the command runs in. |
| `TMUXY_PLUGIN_CONTEXT_JSON` | The context, below. |
| `TMUXY_SELECTION_FILE` | Only for a selection action: a file (owner-only) holding the selected text, byte for byte; removed when the command exits. |

A `[[cli]]` verb's command (`tmuxy plugin <verb>`) gets the same variables (no selection), runs in
the caller's working directory, and has `trigger: "cli"` in its context.
An `exec` item's, or a `list` or `pane` panel's, command gets them too,
runs in the plugin's directory, has an empty `TMUXY_TARGET_PANE`, and has `trigger:
"ui"` and `item` in its context.

As every process in a tmuxy pane, a command also has `TMUX`, `TMUX_PANE` (the
pane it runs in) and the `tmuxy` CLI.

### `TMUXY_PLUGIN_CONTEXT_JSON`

```json
{
  "plugin": "chrome-devtools",
  "action": "open",
  "trigger": "menu",
  "pane": { "id": "%3", "cwd": "/home/me/project", "command": "zsh" },
  "tab": "@2",
  "session": "main",
  "selection_file": "/…/plugins/.run/….selection",
  "link": { "url": "https://…", "text": "src/main.rs:42", "captures": { "line": "42" } },
  "settings": { "download_dir": "~/Downloads" }
}
```

| Field | Meaning |
| --- | --- |
| `trigger` | `menu` (a menu item), `action` (`tmuxy plugin action`), `cli` (`tmuxy plugin <verb>`), `key` (a `[[keys]]` binding), `link` (a `[[link_handlers]]` click), `guard` (a `[[guards]]` command), `ui` (an `exec` item, or a `list` or `pane` panel). |
| `item` | Present only for `trigger: "ui"`: the item's id (`clock.time`). |
| `action` | The action's id; absent for a verb. |
| `pane` | The target pane, as tmux described it when the action opened. |
| `selection_file` | Present only when there is a selection. |
| `link` | Present only for `trigger: "link"`: the URL (also the command's argument), or the matched text and its named captures. |
| `settings` | Every `[[settings]]` value in force (set, else the default), except secrets, which the command reads from `$TMUXY_PLUGIN_CONFIG_DIR/settings.toml`. |

A plugin must ignore fields it does not know.

## Guards

A `[[guards]]` entry: `id` (unique in the plugin), `on` (`pane.close` or
`tab.close`) and `command`, an argv inside the plugin as an action's. The
command gets the environment above, with `TMUXY_TARGET_PANE` the pane closing
(for `tab.close`, the tab's active pane), and:

| Variable | Value |
| --- | --- |
| `TMUXY_GUARD_EVENT` | `pane.close` or `tab.close`. |
| `TMUX_SOCKET` (guards) | The tmux server the close is on, a name or a path: a guard runs in no pane, so it has no `TMUX` to go by. |
| `TMUXY_TARGET_TAB` | Only for `tab.close`: the tab closing (`@N`). |

Its context has `trigger: "guard"`, `guard` (the id), `event`, and `panes`:
every pane the close would end, each `id`, `cwd` and `command`. Its working
directory is the plugin's, its stdin is empty, and its stderr is dropped.

| Exit | Means |
| --- | --- |
| `0` | No objection. |
| `1` | An objection; stdout is the reason (trimmed, at most 3 lines and 300 characters), "<plugin> objects" when empty. |
| anything else, no start, or past 3 s | An objection, "<plugin>: could not check (…)"; past the timeout the guard and its process group are killed. |

They run before `tmuxy pane kill`, `tmuxy tab kill`, MCP's `pane_kill` and
the app's own close of one pane or one tab; the app shows each objection's
reason and `[plugin:guard]` in its close dialog.

## The CLI

A plugin may call any `tmuxy` verb a user may; these are the ones whose
`--json` shapes and exit codes are part of this API:

| Verb | Use |
| --- | --- |
| `tmuxy pane list [--all] --json` | The panes of a tab (`--all`: of the session), one object each: `id`, `tab`, `width`, `height`, `command`, `active`, `title`, `label`, `state` (the pane's `@tmuxy-pane-state` word, `""` when unset; [TMUX-TAGS.md](TMUX-TAGS.md)) and `cwd` (its current folder). |
| `tmuxy pane capture <pane> [--json]` | What a pane shows. |
| `tmuxy pane send -t <pane> <keys…>` | Type into a pane (asks the user there first). |
| `tmuxy pane run [--wait] -- <cmd…>` | Run a command in a new pane. |
| `tmuxy pane float [cmd…]`, `tmuxy tab create [--json]` | Open a float or a tab. |
| `tmuxy open <file.md\|file.html>` | Show a document or a page in a pane (sandboxed; a page talks back through `tmuxy.emit`, below). |
| `tmuxy pane listen [<pane>] [--from-start] [--wait <duration>]` | The lines a preview pane receives, one JSON object a line, until the preview ends (exit `0`); `1` when the pane shows no preview within `--wait` (10 s). |
| `tmuxy plugin action <plugin>:<id> [--pane %N] [--wait] [-- args…]` | Run an action, this plugin's or another's. |
| `tmuxy plugin path <name>` | The directory a plugin (a dependency) is installed in. |
| `tmuxy plugin config <name> [<key> [<value>]] [--json]` | Read or set this plugin's settings. |
| `tmuxy preset list --json` | Every installed preset, one object each: `plugin`, `id`, `title`, `theme` (`null` when none). |
| `tmuxy preset apply <plugin>:<id> [--dry-run] --json` | `{"ok":true,"dryRun":…,"areas":[{"area","before","after"}],"theme":…,"pinned":[…]}`: each area that changes, the theme selected, what `ui.toml` or `tmuxy.conf` kept. |
| `tmuxy preset export <name> [--dir D] --json` | `{"ok":true,"path":…,"theme":…,"depends":[…],"notes":[…]}`. |
| `tmuxy plugin guard <pane.close\|tab.close> <target> [--json]` | Run every plugin's guards for a close: one objection a line (`--json`: `{"ok":…,"objections":[{"plugin","guard","message"}]}`); exit `1` when any objects. |

Exit codes, for every verb: `0` ok, `1` failed (or declined), `2` bad command
line, `3` target not found, `4` no tmux server, `130` interrupted; `--wait`
exits with the command's own status. A failure under `--json` is one object,
`{"ok":false,"error":"…","code":N}`.

## Mirrors and hidden windows

Two tags let a plugin draw one pane inside another's box, at a smaller size
than the pane runs at. The plugin does every tmux step itself, through its
command's `run-shell` path as for anything else it changes:

| Tag | Scope | Values | What tmuxy does |
| --- | --- | --- | --- |
| `@tmuxy-window-type` | window | `hidden` | The window is shown nowhere: no tab, float, tree row or `tmuxy tab list` entry. tmuxy never resizes it, so it keeps the size the plugin gives it with `resize-window`. Its panes keep running and streaming to every client. Tag it in the command list that creates it (`break-pane -d`, then `set -w`, then `resize-window`), or it is sized as a tab for a moment. |
| `@tmuxy-pane-mirror` | pane | `%<pane-id>` | The tagged pane (the stand-in) draws that pane's screen instead of its own, scaled down until all of it fits the stand-in's box, anchored at the top-left corner and never enlarged. Keys typed while the stand-in is active, a paste, and the mouse (clicks, selection, the wheel, copy mode) go to the named pane, mapped through the scale; the stand-in stays the active pane. Its header, its tab's icon and the tree name the named pane's program. |

A mirror is honoured only while the named pane exists, is not the stand-in,
and carries no mirror tag of its own (no chains, so no cycles). Unset the tag,
or kill the named pane, and the stand-in draws itself again. A session
restore brings a hidden window back as a tab and drops the mirror tag, since
pane ids do not survive a restore: a plugin that wants its mirror back sets it
up again.

## Preview pages

A page shown with `tmuxy open` gets one global before its own scripts run:

| In the page | What it does |
| --- | --- |
| `tmuxy.emit(value)` | Types `{"emit":<value>}` and Enter into the page's own pane, `value` as one line of JSON (every character outside printable ASCII a `\uXXXX` escape). Returns `true` once the app has it, `false` when it is dropped: more than 20 at once, or 10 a second after that. Throws a `TypeError` for a value JSON cannot hold (`undefined`, a function, a cycle, a BigInt) and a `RangeError` for one over 16,384 bytes as JSON. |

The app types the line only while the pane runs the preview: a line emitted
after the preview ended goes nowhere. A markdown document's form controls
type `{"input":<name>,"type":<type>,"value":<value>}` the same way.
`tmuxy pane listen` prints every such line, one per line; a plugin must ignore
an object whose key it does not know.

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

## The tmux options

A plugin may read the `@tmuxy-*` options documented in
[TMUX-TAGS.md](TMUX-TAGS.md) and set `@tmuxy-pane-state` and `@tmuxy-label` on
its own pane (through the CLI: `tmuxy pane state`, `tmuxy pane run --label`).
`@tmuxy-plugins` and `@tmuxy-plugins-rev` are tmuxy's own; a plugin never
writes them. Each plugin's entry in the inventory lists its actions, the hosts
its link handlers take (`link_hosts`), whether it has text handlers
(`text_links`), and the closes it guards (`guards`: `pane.close`,
`tab.close`); a reader must ignore a field it does not know. A plugin may
read `@tmuxy-cell-px`, the size of a cell in CSS pixels, to turn a mouse pixel
into a cell ([MOUSE.md](MOUSE.md#the-cell-size)).

## Held by

`tests/cli/cli-plugin.test.js` (dispatch, the reserved nouns),
`packages/tmuxy-server/tests/plugin_install.rs` (install, the gate, the
lockfile), `tmuxy_core::plugins` unit tests (manifest, context, tokens,
guards), `plugin_features.rs`, `tests/cli/cli-pane.test.js` and
`tests/18-plugin-guards.test.js` (guards: the CLI's, the app's),
`tests/17-plugins.test.js` (the menus, every surface, the selection file),
[PLUGINS-UI.md § Held by](PLUGINS-UI.md#held-by) (`[ui]`, presets, the theme contract),
`previewBridge.test.ts` and `tests/14-widget-preview-emit.test.js` (`tmuxy.emit`)
and `tests/cli/cli-pane-listen.test.js` (`pane listen`).
