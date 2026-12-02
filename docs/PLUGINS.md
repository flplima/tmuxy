# Plugins

A plugin adds **actions** to tmuxy's menus and **verbs** to its CLI (`tmuxy plugin <verb>`). It is a
directory with a `tmuxy-plugin.toml` manifest and the commands it names,
usually a GitHub repository.

```sh
tmuxy plugin search chrome                            # the index: repositories with the topic
tmuxy plugin install chrome-devtools                  # by name, or someone/tmuxy-chrome-devtools
tmuxy plugin list                                     # what is installed, at which commit
tmuxy plugin action chrome-devtools:open              # run an action on this pane
tmuxy plugin update [name]                            # move to the latest commit; asks again
tmuxy plugin remove chrome-devtools [--purge]
```

Reviewing an agent's changes in a pane is the `diff` plugin's job, not tmuxy's.
Making a worktree with its tab and agent is the `worktree` plugin's job.

What a plugin can rely on from tmuxy (CLI verbs, environment variables, the
context JSON, exit codes) is listed in [PLUGIN-API.md](PLUGIN-API.md).

## Security model

**The trust boundary is the install gate.** A plugin's commands run
**unsandboxed, as you, with the tmux socket**: they can read and type into
every pane (see [SECURITY.md](SECURITY.md)). Nothing tmuxy sets in the
environment or in a pane option can confine them, so tmuxy does not pretend
to. Neovim and VS Code make the same call; only Zellij sandboxes, at the
cost of a WASM runtime.

What tmuxy does guarantee:

- **Nothing a plugin ships runs before you say yes.** The fetch is a fresh
  repository fetched at the exact commit the gate shows, with every way git
  runs code switched off: no system or global git config (so no
  `insteadOf`, credential helper, hooks path or fsmonitor of yours applies),
  HTTPS only, hooks and LFS filters disabled, no submodules, symlinks checked
  out as plain files. The checkout's `.git` is dropped once its commit is
  verified (`tmuxy_core::plugins::fetch`).
- **The gate asks a person.** It shows the commit, every action, verb,
  link handler, key, setting, theme, dependency and required command, what
  its layout runs and the areas it places items in, and
  the warning above, and reads the answer from `/dev/tty`, never stdin.
  Without a terminal it prints the same table on stderr and fails closed
  unless given `--yes` with a `--sha <commit>` for every commit it shows (the
  plugin's and each dependency it fetches): a script names the commits it
  reviewed, never "whatever is there now". `update` shows what changed in
  every one of those sections and asks again.
- **Commands stay inside the plugin.** Every `command` is an argv whose
  program is a path inside the plugin, resolved and checked again at every
  launch (a symlink out of the directory is refused), and run directly,
  never by a shell.
- **Data travels as data.** What reaches a plugin (the selected text, the
  pane's cwd) is in a file or in JSON, never on a shell or tmux command line
  (see [How an action runs](#how-an-action-runs)).

## The manifest

```toml
[plugin]
api = 1                                   # the plugin API (breaking changes bump it)
min_tmuxy = "0.2.0"                       # additions: refused by an older tmuxy
name = "chrome-devtools"                  # lowercase letters, digits, '-'
version = "0.1.0"
description = "Chrome DevTools in a pane"
platforms = ["linux", "macos"]            # leave out for every platform
requires = ["node"]                       # commands checked on PATH at install

[[actions]]
id = "open"
title = "Open DevTools"                   # the menu label
menu = "pane"                             # "app" | "pane" | "selection", or leave out
surface = "popup"                         # "split" | "tab" | "float" | "popup" | "zoomed"
size = { width = "80%", height = 30 }     # float and popup only; numbers are cells
command = ["bin/open", "--port", "9222"]  # an argv inside the plugin, never a shell line
platforms = ["macos"]                     # this action only here; leave out for the plugin's own list

[[cli]]
verb = "devtools"                         # `tmuxy plugin devtools …`, run in the caller's shell
description = "Attach DevTools to a URL"
command = ["bin/cli"]
platforms = ["linux"]                     # likewise, per verb
```

`platforms` on `[plugin]` is where the plugin runs at all; on an action or a
`[[cli]]` verb it hides that one entry elsewhere (`runs_on` in
`tmuxy-core/src/plugins/manifest.rs`): the menus, key bindings, link handlers
and `tmuxy plugin action` see only what runs on this platform, and an empty
list is an error. Unknown keys are errors, the file is capped at 64 KiB, and `tmuxy plugin
check <dir>` reports every problem with its line (`tmuxy-plugin.toml:12:1:
unknown field 'surfce'`).

| Key | Meaning |
| --- | --- |
| `menu = "app"` | The app menu's **Plugins** submenu by default; acts on the active pane. |
| `menu = "pane"` | Every pane menu's **Plugins** submenu by default (header, right-click, sidebar tree); acts on that pane. |
| `menu = "selection"` | The menu over selected text; the text reaches the command in `TMUXY_SELECTION_FILE`. |
| `surface = "split"` | A pane split beside the target. |
| `surface = "tab"` | A tab of its own, brought to the front. |
| `surface = "float"` | A float over the target's tab, with its header. |
| `surface = "popup"` | A float without a header over a dimmed tab; it closes when its command exits. |
| `surface = "zoomed"` | A split, zoomed to fill the tab. |

The Plugins submenu is the home of the actions nobody placed. A user's
`ui.toml` can put any plugin action anywhere in the menus, as an item whose
`action` is `<plugin>.<id>`; the Plugins submenu then leaves it out
([CUSTOMIZATION.md](CUSTOMIZATION.md)). `tmuxy ui actions` lists them all.

A plugin can also put items in the menus, bars and sidebars with a `[ui]`
table, and ship whole looks as `[[presets]]`: [PLUGINS-UI.md](PLUGINS-UI.md).

Every surface's pane closes when its command exits. A command that exits
with a failure keeps its pane open until Enter, so its error stays readable.

A `[[cli]]` verb runs as `tmuxy plugin <verb> [args…]`, so it may not be one
of `tmuxy plugin`'s own commands (`install`, `list`, … `new`) or another
plugin's. If a later tmuxy adds a `plugin` command a plugin already uses as a
verb, the built-in wins and `tmuxy plugin list` says the verb is shadowed.

### Your own plugin

`~/.config/tmuxy/tmuxy-plugin.toml` with `name = "user"` is your own plugin:
the same schema, no install and no gate, its commands relative to the config
dir. Saving it applies it, as saving `tmuxy.conf` does (so do `tmuxy config
reload` and the app menu's Reload Config): its actions go in the menus and
its keys are bound. `tmuxy keymap` lists its actions, verbs and keys, and any
key a binding of yours holds.

## Links, keys, settings, dependencies and themes

```toml
[[link_handlers]]
id = "artifact"
match = "url"                              # a URL on one of these hosts…
hosts = ["claude.ai"]                      # lowercase; punycode for an international name
path_regex = "/public/artifacts/[A-Za-z0-9-]+"   # …whose whole path matches
schemes = ["https"]                        # the default; "http" only with localhost hosts
action = "open"

[[link_handlers]]
id = "file-line"
match = "text"                             # plain text the pattern covers where it was clicked
pattern = '(?P<path>[\w./-]+):(?P<line>\d+)'
action = "open"

[[keys]]
key = "M-a"                                # C-/M-/S-, then a letter, digit, F1-F12 or a named key
table = "prefix"                           # "prefix" (default) or "root"
action = "open"

[[settings]]
key = "download_dir"
type = "string"                            # string | bool | int | enum (+ values = […])
default = "~/Downloads"
description = "Where artifacts go"

[[settings]]
key = "token"
type = "string"
secret = true                              # never printed, logged or put in the context

[[themes]]
id = "night"
file = "themes/night.css"                  # listed as "Night (claude-artifacts)"
```

And in `[plugin]`: `depends = [{ name = "lib", source = "someone/tmuxy-lib", ref = "v1" }]`.

**Link handlers.** A Cmd/Ctrl+click on a link or on text in a pane opens the
handler's action instead of the browser; the URL is also the command's
argument (the argv `tmuxy plugin action <plugin>:<id> -- <url>` gives it),
and the link is `link` in its context. Pane output is untrusted,
so the client only pre-selects (a URL whose host a plugin declares, a click on
plain text when some plugin has text handlers) and the server decides. A URL
is checked as parsed, never as a string: the handler's `schemes` (`https` when
left out; `http` and explicit `ports` only for `localhost` hosts —
`tmuxy-core/src/plugins/manifest/validate.rs`), no `user@`, the exact host, the path regex matched
whole. A text pattern runs in Rust's linear-time `regex` over the one
line clicked, never as a regex in the page, so a pattern cannot freeze the UI
whatever a pane prints. Adding **Shift** goes straight to the browser. The
first handler in install order (your own plugin first) wins.

**Keys.** A plugin key runs its action on the pane it was pressed in. It is
bound at install, when a server attaches and after every config reload
(`tmuxy config reload`, the app menu's, a saved `tmuxy.conf`), read and
bound over the app's own tmux connection after the config, and removed with
the plugin. **Your bindings always win:** a key already
bound is skipped, never replaced, and `tmuxy plugin list` says so (unbind
yours in `tmuxy.conf` to give it to the plugin). The menus show the key beside
the action.

**Settings.** `tmuxy plugin config <name>` lists them, `config <name> <key>`
reads one, `config <name> <key> <value>` sets it (checked against its type),
`--unset` puts the default back. Values live in the plugin's config dir as
`settings.toml` (owner-only), reach every command as `settings` in its
context, and replace the `@tmuxy-<plugin>-*` tmux options a plugin might
otherwise use, which every process with the socket can read. A **secret**
is set from the terminal with echo off when no value is given, shown only as
"set" or "empty", and left out of the context, the log and every listing:
the plugin reads it from `settings.toml` itself.

**Dependencies.** Installing a plugin installs what it `depends` on, every
commit pinned, all in **one** gate. A dependency already installed must come
from the source named; cycles are refused. A dependent finds one with
`tmuxy plugin path <name>`, or calls its verbs and actions. `remove` refuses
a plugin others need (`--force` removes them too, naming them first).

**Themes.** A plugin theme joins the built-ins and your own in the theme
menu as `<plugin>__<id>`; your own and the built-ins win a name. Its CSS runs
in the app's own document and can restyle or hide anything, the install gate
included, so the gate lists it. When its plugin goes, a page using it falls
back to the default theme.

## Guards

```toml
[[guards]]
id = "unpushed"
on = "tab.close"                 # "pane.close" | "tab.close"
command = ["bin/check-close"]    # an argv inside the plugin, like an action's
```

A guard lets a plugin object before a pane or a tab closes: a git plugin
names the commits a tab's repository has not pushed. It runs **automatically,
every time** `tmuxy pane kill` (`pane.close`), `tmuxy tab kill` (`tab.close`),
MCP's `pane_kill` (`pane.close`) or the app (a pane's or a float's ✕, the
menus, a tab's close, a typed `kill-pane` or `kill-window`) is about to close
something, beside the busy-pane check and under the same switches: `--force`
(MCP `force`) and `@tmuxy-confirm-close off` skip it. So the gate lists guards in a section of
their own, and an update that adds or changes one asks again.

The command runs in the plugin's directory with an action's environment, plus
`TMUXY_GUARD_EVENT` and, for `tab.close`, `TMUXY_TARGET_TAB`; its context
lists every pane the close would end (contract in
[PLUGIN-API.md](PLUGIN-API.md#guards)). Its stdin is empty. **Exit 0** lets the
close go on; **exit 1** objects, with its stdout (trimmed, at most three lines
and 300 characters) as the reason, or "<plugin> objects" when it printed
nothing. Any other exit, a command that does not start, and one still running
after **3 seconds** (killed, with what it started) object too, as "<plugin>:
could not check (…)": a guard that could not look is no yes. Every guard runs
at once, so several cost one timeout. The CLI and MCP name each objection with
its `[plugin:guard]` in one refusal beside the busy panes; each run goes to
the plugin's log. `tmuxy plugin guard <event> <target> [--json]` runs them by
hand and exits 1 when one objects (`packages/tmuxy-core/src/plugins/guards.rs`).

**In the app.** The inventory names the closes each plugin guards, so a close
no plugin guards goes at once, with no round trip. One that some plugin
guards is held while the server runs them (`run_close_guards`), the close
dialog saying it is asking plugins; then, with no objection and no busy pane,
it closes. Otherwise the dialog lists each objection with its
`[plugin:guard]` beside the busy panes: Enter closes, Escape keeps. A call
that fails or never answers is one objection, "plugins: could not check (…)".

**Limits.** A guard is a courtesy, not a lock: a raw `tmux kill-pane`, a
shell's `exit`, and a close of several panes or tabs at once (`kill-pane -a`,
`kill-session`) run no guards. The in-browser guests have no plugins and ask
none.

## Where things live

| What | Where |
| --- | --- |
| What is installed, at which commit | `<config_dir>/plugins.json` (owner-only). Sync it with your dotfiles: `tmuxy plugin install` with no argument installs exactly what it lists. |
| Checkouts | `<state_dir>/plugins/<name>@<commit>/`, one per commit. `update` installs the new commit beside the old one; a checkout is deleted only once the lockfile no longer names it and no process runs from it (checked after `update` and `remove`, and when a server starts). A running action never loses its files. |
| A plugin's config and credentials | `<config_dir>/plugins/<name>/` (`TMUXY_PLUGIN_CONFIG_DIR`), `settings.toml` among them. Kept on update, and on `remove` unless `--purge`. Credentials belong here, never in the checkout. |
| A plugin's caches and log | `<state_dir>/plugins/<name>.state/` (`TMUXY_PLUGIN_STATE_DIR`). `tmuxy plugin log <name> [-f]` prints the log. |

`tmuxy config paths` prints the real locations on this machine.

## How an action runs

```
 menu item / tmuxy plugin action p:a
        │
        ▼
 tmuxy plugin action (the caller's process; waits there with --wait)
   reads the manifest, checks the command, describes the pane,
   writes .run/<token>.json (owner-only: pane, cwd, selection),
   opens the declared surface, one command list through tmux run-shell, running:
        tmuxy plugin exec <plugin> <action> <token>      ← names and a token only
        │
        ▼
 tmuxy plugin exec (the new pane's process)
   reads the token once and deletes it,
   writes the selection to TMUXY_SELECTION_FILE (owner-only, removed on exit),
   sets the plugin's environment, runs the argv in the plugin's directory,
   logs the start and the exit status
```

A selected text goes from the client to the tmuxy server
(`prepare_plugin_action`), which writes it into the token: the client's tmux
command names only the token. A Tauri app attached over SSH has no local
plugins of the remote's, so selection actions need tmuxy on the machine the
tmux server runs on.

The menus learn of plugins from the tmux server, not from a file: install,
update, remove, `tmuxy config reload` and every server as it attaches write the
inventory into the global options `@tmuxy-plugins` (base64 JSON) and
`@tmuxy-plugins-rev` ([TMUX-TAGS.md](TMUX-TAGS.md)): each plugin's menu
actions, link hosts, and the closes it guards. The rev rides the state
stream; a new one has the client read the inventory once. So a web client, a
local desktop app and one attached over SSH all show the plugins of the tmux
server they are on.

## Writing one

```sh
tmuxy plugin new hello              # writes tmuxy-hello/: a manifest, bin/hello, a README
tmuxy plugin install --path tmuxy-hello --yes   # a live link: edits apply without reinstalling
tmuxy plugin action hello:hello     # or the pane menu's Plugins submenu
tmuxy plugin log hello
tmuxy plugin check tmuxy-hello
```

A linked plugin shows as `dev` in `tmuxy plugin list`; installing over it is
refused until it is removed.

**The index.** Every six hours `.github/workflows/plugin-index.yml` lists
every public repository with the GitHub topic **`tmuxy-plugin`**, checks each
manifest in it (at the root or in subdirectories) with `tmuxy plugin check`,
and publishes the ones that pass as `plugins.json` on the repository's
`plugin-index` branch, which `tmuxy plugin search`, `install <name>` and
[tmuxy.sh/plugins](https://tmuxy.sh/plugins) read. Repositories left out are
named in the run's summary with why. Two plugins with one name are both
listed and install by their source. The index is a convenience, not a trust
signal: `install <name>` only finds the repository, and installs the commit
the gate shows. `TMUXY_PLUGIN_INDEX` points the CLI at another index.

**Naming.** Call the repository `tmuxy-<name>` (`tmuxy-chrome-devtools`, with
`name = "chrome-devtools"` in the manifest); `tmuxy plugin new` does. The name
is a convention, not how plugins are found: give the repository the GitHub
topic **`tmuxy-plugin`**, which is what a plugin index looks for, together with
a manifest that passes `tmuxy plugin check`. One repository may hold several
plugins in subdirectories: `tmuxy plugin install owner/repo/plugins/one`.

**A compiled plugin** ships a launcher script as its `command`, which picks the
binary for the platform (`uname -s`, `uname -m`); `tmuxy plugin new` writes one
into its README.

**Reserved names.** No plugin may be called `core` (tmuxy's own presets and
`core.` ids) or `user` ([your own manifest](#your-own-plugin)): `new`,
`check`, `install` and `tmuxy preset export` refuse both and say why. The
plugin API grows this refusal for names that never worked properly.

**Ref and commit.** `owner/repo@v1.2` follows a tag or branch: `update` moves
to its latest commit. `owner/repo@<40-hex>` pins a commit.

## Two-way pages

A plugin's UI can be an HTML page shown in a pane with `tmuxy open`. Data
goes into the page as the file: the plugin writes it again and the preview
reloads, scrolled where the reader was. Data comes out of the page as lines:
`tmuxy.emit(value)` in the page types `{"emit":<value as JSON>}` into the
pane, and `tmuxy pane listen` hands each line to a handler. The pattern, in
the action's command:

```sh
render >page.html                                  # the first state
tmuxy pane listen "$TMUX_PANE" | handler >>"$TMUXY_PLUGIN_STATE_DIR/handler.log" 2>&1 &
exec tmuxy open page.html
```

The listener goes first and waits for the preview (10 s at most), so it
misses no line; it ends when the preview does (Ctrl+C, or the pane closed),
and with it the handler's input. The handler reads one JSON object a line,
acts, and answers by rendering `page.html` again. Its output goes to a file,
not the pane, where the preview draws. A line is what a page said, so the
handler treats it as data from an untrusted source: parse it, never run it.
`tmuxy.emit` returns `true` once the line is handed to the app, `false` when
the page emits faster than 20 at once then 10 a second (that one is
dropped), and throws for a value JSON cannot hold or longer than 16 KiB as
JSON; [PLUGIN-API.md](PLUGIN-API.md#preview-pages) has the contract.

## Not yet

Planned: reactive plugins (`tmuxy events`, `[[services]]`), a settings UI
(settings are set with `tmuxy plugin config` for now), and link handlers
inside preview pages.
