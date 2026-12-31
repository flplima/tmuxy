# The plugin API

What a plugin may rely on from tmuxy. Everything else is internal and may
change in any release.

tmuxy is under active development and breaks its own internals freely
(AGENTS.md); this surface is the exception. **Removing or changing anything
listed here needs `api = 2`** in the manifests that use it. **Adding to it**
(a new variable, a new verb, a new JSON field) is allowed in any release, and
a plugin that needs the addition says so with `min_tmuxy`.

The policy step holds this: `bin/ci/plugin-api.mjs` reads the surface from
the code and from the tables of this page and of the `PLUGIN-API-*.md` pages
it links into `bin/ci/plugin-api.snapshot.json`, and a change that removes or
alters an entry fails unless the API version moves. Record an addition with
`node bin/ci/plugin-api.mjs --update`.

## The manifest

`[plugin] api = 1`, and the schema in [PLUGINS.md](PLUGINS.md#the-manifest).
A tmuxy refuses a manifest whose `api` it does not implement, and one whose
`min_tmuxy` is newer than itself. It also refuses control and invisible
characters in any text field of a manifest (stricter than before, and kept
within `api = 1`: such input only ever forged the install gate). `[ui]` and `[[presets]]`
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
| `TMUXY_PAGE_DATA` | Only for a [page method](PLUGIN-API-PAGES.md#page-methods) whose page has a data file: that file. |
| `TMUXY_PAGE_SOURCE` | Only for a page method whose page an [opener](PLUGIN-API-PAGES.md#openers) opened a file in: that file. |
| `TMUXY_SELECTION_FILE` | Only for a selection action: a file (owner-only) holding the selected text, byte for byte; removed when the command exits. |

A `[[cli]]` verb's command (`tmuxy plugin <verb>`) gets the same variables (no selection), runs in
the caller's working directory, and has `trigger: "cli"` in its context.
An `exec` item's, or a `list` or `pane` panel's, command gets them too,
runs in the plugin's directory, has an empty `TMUXY_TARGET_PANE`, and has `trigger:
"ui"` and `item` in its context.

As every process in a tmuxy pane, a command also has `TMUX`, `TMUX_PANE` (the
pane it runs in; the target pane with `surface = "none"`) and the `tmuxy` CLI.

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
| `trigger` | `menu` (a menu item), `action` (`tmuxy plugin action`), `cli` (`tmuxy plugin <verb>`), `key` (a `[[keys]]` binding), `link` (a `[[link_handlers]]` click), `guard` (a `[[guards]]` command), `ui` (an `exec` item, or a `list` or `pane` panel), `method` (a `[[methods]]` command, with `method` and `page`), `open` (an `[[openers]]` command, with `file` and `page`). |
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
| `tmuxy open <file> [--with <plugin>]` | Show a file of another type with the plugin that opens it (`[[openers]]`): its page, with the file's content as the page's data ([PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#openers)). |
| `tmuxy plugin open-with [<ext> [<plugin>\|--unset]] [--json]` | List the file types plugins open and the plugin kept for each; keep one, or forget it. |
| `tmuxy pane listen [<pane>] [--from-start] [--wait <duration>]` | The lines a preview pane receives, one JSON object a line, until the preview ends (exit `0`); `1` when the pane shows no preview within `--wait` (10 s). |
| `tmuxy pane call <pane> <method> ['<json>'] [--for <duration>] [--json]` | Run a method a plugin declares for the page a pane shows; the answer is the command's stdout. Exit `0` it exited `0`, `1` another status, a timeout or no start, `2` arguments that fail the check or an unknown method, `3` no such pane or a pane with no page methods. `--json`: `{"ok":true,"output":…}`; a failure adds `status` and `output` when the command ran. |
| `tmuxy pane call <pane> --list [--json]` | The page's methods, one a line: name, title, arguments; `--json`: an array of `name`, `title`, `args`. |
| `tmuxy plugin action <plugin>:<id> [--pane %N] [--wait] [-- args…]` | Run an action, this plugin's or another's. |
| `tmuxy plugin path <name>` | The directory a plugin (a dependency) is installed in. |
| `tmuxy plugin config <name> [<key> [<value>]] [--json]` | Read or set this plugin's settings. |
| `tmuxy tab layout [-t <tab>] <plugin>.<layout>\|off` | Ask for a layout, or let the tab go ([PLUGIN-API-LAYOUTS.md](PLUGIN-API-LAYOUTS.md)). `-t` takes a pane in the tab too. |
| `tmuxy tab state [-t <tab>] [<plugin>.<key> [<value>\|--unset]] [--json]` | Read or write what the plugin keeps on a tab ([State on a tab](#state-on-a-tab)). `--json` answers a read with one object, `{"<plugin>.<key>":"…"}`. |
| `tmuxy preset list --json` | Every installed preset, one object each: `plugin`, `id`, `title`, `theme` (`null` when none). |
| `tmuxy preset apply <plugin>:<id> [--dry-run] --json` | `{"ok":true,"dryRun":…,"areas":[{"area","before","after"}],"theme":…,"pinned":[…]}`: each area that changes, the theme selected, what `ui.toml` or `tmuxy.conf` kept. |
| `tmuxy preset export <name> [--dir D] --json` | `{"ok":true,"path":…,"theme":…,"depends":[…],"notes":[…]}`. |
| `tmuxy plugin guard <pane.close\|tab.close> <target> [--json]` | Run every plugin's guards for a close: one objection a line (`--json`: `{"ok":…,"objections":[{"plugin","guard","message"}]}`); exit `1` when any objects. |

Exit codes, for every verb: `0` ok, `1` failed (or declined), `2` bad command
line, `3` target not found, `4` no tmux server, `130` interrupted; `--wait`
exits with the command's own status. A failure under `--json` is one object,
`{"ok":false,"error":"…","code":N}`.

## State on a tab

A plugin keeps small values on a tab with `tmuxy tab state <plugin>.<key>
<value>`: a key is up to 40 lowercase letters, digits and dashes, a value up to
64 letters, digits and any of `. _ : @ % + -`. They live in one window option,
`@tmuxy-tab-state`, as `<plugin>.<key>=<value>` words, so they go with the tab,
reach every client and come back with a saved session. At most 64 are read off
a tab. An action's command names the tab by `-t "$TMUXY_TARGET_PANE"`: the pane
it runs in is another one, for most surfaces in another tab. A plugin writes
only its own keys; nothing stops it from reading or writing others.

An action in the app or pane menu can follow its tab with two keys, each a
rule: `{ state = "<key>" }` (the key is set), `{ state = "<key>", is =
"<value>" }`, or `{ layout = "<id>" }` (the tab asks for that `[[layouts]]`
entry of the plugin).

| Key | While the rule holds |
| --- | --- |
| `checked` | The menu item, a checkbox for having this key, is checked. |
| `disabled` | The menu item is greyed out. Keys, links and `tmuxy plugin action` still open the action. |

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

What a page shown with `tmuxy open` may rely on is in
[PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#preview-pages).

## Themes

What a `[[themes]]` file may rely on, its selectors and its tokens, is in
[PLUGIN-API-THEMES.md](PLUGIN-API-THEMES.md#themes).

## Layouts

`[[layouts]]`: a module that keeps a tab's panes in shape, what it is asked
and what it may answer: [PLUGIN-API-LAYOUTS.md](PLUGIN-API-LAYOUTS.md).

## The tmux options

A plugin may read the `@tmuxy-*` options documented in
[TMUX-TAGS.md](TMUX-TAGS.md) and set `@tmuxy-pane-state` and `@tmuxy-label` on
its own pane (through the CLI: `tmuxy pane state`, `tmuxy pane run --label`).
`@tmuxy-plugins` and `@tmuxy-plugins-rev` are tmuxy's own; a plugin never
writes them. Each plugin's entry in the inventory lists its actions, the hosts
its link handlers take (`link_hosts`), whether it has text handlers
(`text_links`), and the closes it guards (`guards`: `pane.close`,
`tab.close`), and its layouts (`layouts`); a reader must ignore a field it does not know. A plugin may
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
