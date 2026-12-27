# Personalizing tmuxy

tmuxy keeps its files in three directories, split by who owns them. Only the
first is yours, and it is the only one you edit; it is safe to keep in a
dotfiles repo and symlink, because tmuxy never writes into it after the first
run unless you ask (`tmuxy plugin install` records what it installed in
`plugins.json`). Edits there apply to the running app — a saved file is picked up within a
second, no restart and no page reload.

| Directory | Default | Owner | Rule |
| --- | --- | --- | --- |
| config | `~/.config/tmuxy` (`$XDG_CONFIG_HOME/tmuxy`) | you | Written once, on the very first run. Safe to edit, safe to symlink. |
| data | `~/.local/share/tmuxy` (`$XDG_DATA_HOME/tmuxy`, `TMUXY_DATA_DIR`) | tmuxy | Mirrored from the app on every launch, read-only. Read, copy, never edit. |
| state | `~/.local/state/tmuxy`, macOS `~/Library/Application Support/tmuxy` (`TMUXY_STATE_DIR`) | tmuxy | This machine's state. Not config: do not share it between machines. |

`tmuxy config paths` prints every file below with its real location on this
machine (`--json` for a script).

## The files, and who owns them

| File | Dir | Owner | Safe to edit | Safe to symlink | What it is |
| --- | --- | --- | --- | --- | --- |
| `tmuxy.conf` | config | you | yes | yes | Your overrides. tmuxy sources its defaults before it and its essentials after it. |
| `custom.css` | config | you | yes | yes | Your CSS, loaded last. Create it to tweak anything the themes do not cover. |
| `themes/<name>.css` | config | you | yes | yes | Your themes. A name of a built-in replaces that built-in; any other name adds a theme. |
| `icons/<name>.svg` | config | you | yes | yes | SVG icons an `@tmuxy-icon-<process>` option names (`claude.svg`). |
| `permissions.json` | config | you | yes | yes | Rules for what a caller may type into another pane's shell. Absent until you write it. |
| `ui.toml` | config | you | yes | yes | Your layout of the menus, bars and panels (see The layout below). Absent until you write it. |
| `tmuxy-plugin.toml` | config | you | yes | yes | Your own actions and verbs: the `user` plugin (see Plugins below). |
| `plugins.json` | config | you | yes | yes | The plugins installed, each pinned to a commit. Sync it; `tmuxy plugin install` reinstalls exactly that. |
| `plugins/<name>/` | config | you | yes | yes | Each plugin's `settings.toml` (`tmuxy plugin config`) and credentials; kept unless `remove --purge`. |
| `server.env` | config | you | yes | yes | The web server `tmuxy server install` keeps running reads `TMUXY_PASSWORD=…` from here. Create it with mode 0600. |
| `tmuxy.defaults.conf` | data | tmuxy | no | no | tmuxy's taste: prefix, status line, bindings, the `@tmuxy-*` defaults. |
| `tmuxy.essentials.conf` | data | tmuxy | no | no | The settings tmuxy cannot work without, sourced first and last. |
| `ui.defaults.toml` | data | tmuxy | no | no | The default layout of the menus, bars and panels, which `ui.toml` changes. |
| `tmuxy.conf.example` | data | tmuxy | no | no | The starter `tmuxy.conf`; `tmuxy config init` copies it into the config dir. |
| `themes/<built-in>.css` | data | tmuxy | no | no | The bundled themes, to read or copy. |
| `bin/` | data | tmuxy | no | no | The `tmuxy` CLI and its helper scripts. |
| `README.md` | data | tmuxy | no | no | This file. |
| `tmuxy.entry.conf` | state | tmuxy | no | no | The chain tmux starts with, built from your files and this machine's choices. |
| `tmuxy.adopted.conf` | state | tmuxy | no | no | The chain for your own tmux server when tmuxy attaches to it: only what tmuxy cannot work without. |
| `tmuxy.state.json` | state | tmuxy | no | no | Choices made in the app's menus (theme, mode, cursor blink and glide, Option as Meta, `use-tmux-conf`), and the layout changes of `tmuxy ui hide/unhide/move`. |
| `servers.json` | state | tmuxy | yes | no | The servers `tmuxy session connect` saved; ssh hosts as this machine reaches them. |
| `trace.json` | state | tmuxy | yes | no | The Debug menu's trace switch. |
| `trace.ndjson` | state | tmuxy | no | no | The action trace, written only while tracing is on (`tmuxy trace` reads it). |
| `tmuxy.log` | state | tmuxy | no | no | The desktop app's log: what a bug report attaches (Help ▸ Reveal Log File). |
| `launcher` | state | tmuxy | no | no | The path of the desktop app the `~/.local/bin/tmuxy` shorthand runs. |
| `tmuxy-<port>.pid` | state | tmuxy | no | no | The pid of the web server on that port. |
| `server.log` | state | tmuxy | no | no | The log of the macOS launchd agent `tmuxy server install` writes (on Linux the journal has it). |
| `ui-values.json` | state | tmuxy | no | no | The values `tmuxy ui set` pushed into the layout's items. |
| `ui-explain.json` | state | tmuxy | no | no | The last run of every `exec` item, for `tmuxy ui explain`. |
| `config-reload` | state | tmuxy | no | no | Touched by `tmuxy config reload`; the app re-sources the chain when it changes. |
| `plugins/` | state | tmuxy | no | no | Plugin checkouts (`<name>@<commit>/`), each plugin's log and state, launch tokens. |
| `preview-messages/` | state | tmuxy | no | no | A preview pane's message log (`tmuxy pane listen`), and the lock a method call (`tmuxy pane call`) holds. |
| `sessions/` | state | tmuxy | no | no | Session snapshots, one directory per tmux socket; a restart restores the latest. |
| `push/` | state | tmuxy | no | no | The web server's push key and the devices subscribed to its notifications. |

## Plugins

A plugin adds actions to the menus and verbs to the CLI (`tmuxy plugin <verb>`). `tmuxy plugin
install owner/repo` shows what it can do and asks first: plugin commands run
unsandboxed as you, with every pane in reach, so install only what you trust.
`plugins.json` here lists what is installed at which commit; synced to another
machine, `tmuxy plugin install` with no argument reproduces it.

Your own actions need no repository: write a `tmuxy-plugin.toml` in this
directory with `name = "user"`, and commands relative to this directory.

    [plugin]
    api = 1
    name = "user"
    version = "0"

    [[actions]]
    id = "htop"
    title = "System Monitor"
    menu = "app"
    surface = "popup"
    command = ["bin/htop"]

`tmuxy config reload` puts it in the menus. The manifest reference is
docs/PLUGINS.md in the tmuxy repository.

## The config chain

tmux starts with `tmuxy.entry.conf`, which sources, in order:

1. `tmuxy.essentials.conf` — first, so the command-aliases every binding uses exist.
2. `tmuxy.defaults.conf` — tmuxy's taste.
3. `~/.tmux.conf` — only after `tmuxy config use-tmux-conf on`.
4. your `tmuxy.conf` — your overrides; no `source-file` line needed.
5. `tmuxy.essentials.conf` again — so no config can take the app apart.

A `source-file` line in your `tmuxy.conf` whose file is not there stops tmux
reading the config at that line, so everything after it is lost. tmuxy warns
about each such line (file, line and target) as it starts; `tmuxy config
doctor` lists them and exits 1 while there are any, and `tmuxy config doctor
--fix` comments each one out in place behind a `# tmuxy config doctor:`
mark, keeping the file as it was beside it as `tmuxy.conf.bak-<date>`.

`tmuxy config check` says what is wrong with your config, by file and line,
without applying it: a line tmux cannot parse, an unknown option, a missing
`source-file`. It reads your `tmuxy.conf` and every file it sources (or the
file you name), and exits 1 if anything is.

While tmux cannot parse your files, `tmuxy config reload`, Reload Config and a
saved `tmuxy.conf` change nothing and name the line, and a restarted app keeps
the running config (a reload puts tmuxy's defaults back first, so a typo would
take your prefix). Only a parse error stops a reload.

## Config beats menu state

A menu choice (the Theme menu, Blinking Cursor, Smooth Cursor, Option as Meta,
Ask Before Sending Keys, Enable Window Transparency) is remembered in `tmuxy.state.json` and put back
after the chain on every start. An option your `tmuxy.conf` sets is **pinned**
instead: the menu shows it as "set in tmuxy.conf" and cannot change it, and
the remembered choice is not put back over it. That holds for
`@tmuxy-theme`, `@tmuxy-theme-mode`, `@tmuxy-transparency`,
`@tmuxy-cursor-blink`, `@tmuxy-smooth-cursor`, `@tmuxy-option-as-meta` and `@tmuxy-send-ask`. To pin a
theme on every machine that shares your dotfiles:

    set -g @tmuxy-theme nord

To hand the choice back to the menu, delete the line.

## Themes

A theme is one CSS file that sets the `--*` variables the UI reads:
`--term-*` (the 16 ANSI colours, foreground, background), `--bg-*`
(surfaces), `--text-*`, `--border-*`, `--accent-*`, `--link-*`, `--error-*`.
The variable names are stable across releases; copy any built-in theme to see
the full list. The built-ins are in the data dir's `themes/`; yours go in the
config dir's `themes/`.

To make your own:

    mkdir -p ~/.config/tmuxy/themes
    cp ~/.local/share/tmuxy/themes/nord.css ~/.config/tmuxy/themes/mine.css

Edit `mine.css`, pick **Mine** in the Theme menu, and every save repaints the
open windows. Saved as `nord.css` instead, it replaces the built-in Nord. Do
not edit a built-in file: it is read-only and rewritten on every launch.

A theme declares a palette per mode in a `:root.theme-dark { … }` block and a
`:root.theme-light { … }` block. The Theme menu greys out a mode the current
theme has no block for. **Auto** draws the mode the theme names in a plain
`:root { --theme-default-mode: light; }` block (`dark` or `light`), and follows
the operating system when it names none.

## Small tweaks without a theme

Two ways, from the most specific down:

1.  `custom.css` — any CSS, loaded after the theme. For a font size, a hidden
    header, a tab-strip tweak. The `--*` variables are a stable contract; the
    class names under them are not, and a release may rename one. Set a
    variable the way the themes do, so it outranks them:

        :root.theme-dark, :root.theme-light {
          --term-background: #101010;
        }

2.  `@tmuxy-css-<variable>` in `tmuxy.conf` — one variable, set like any tmux
    option, so a script or an agent can change it from a pane:

        set -g @tmuxy-css-term-background '#101010'
        set -g @tmuxy-css-accent-blue '#7aa2f7'

    The name is the variable without its `--`; the value is one CSS value.
    A value holding a comment, a backslash, or `url(` (anything that fetches)
    is ignored; put those in `custom.css`.

Precedence, top wins: `custom.css` → `@tmuxy-css-*` → the theme file. The
three are loaded in the opposite order, so at equal specificity the later one
wins — which is why `custom.css` wants the selector above.

## The `@tmuxy-*` options

Set these in `tmuxy.conf` with `set -g`, then `tmuxy config reload` (or just
save the file). Opacities are 0.0–1.0; switches take `on`/`off`.

| Option | Default | What it does |
| --- | --- | --- |
| `@tmuxy-theme` | default | The theme's file stem under `themes/`. |
| `@tmuxy-theme-mode` | auto | `dark`, `light` or `auto` (the theme's default, else the OS). |
| `@tmuxy-opacity` | 1 | Window chrome: title bar, sidebar, the gaps between panes. Below 1 the desktop app is see-through. |
| `@tmuxy-active-pane-opacity` | 1 | The active pane's background. |
| `@tmuxy-inactive-pane-opacity` | 0.7 | Every other pane's background. |
| `@tmuxy-active-text-opacity` | 1 | The active pane's header and text. |
| `@tmuxy-inactive-text-opacity` | 0.7 | Every other pane's header and text — the focus cue. |
| `@tmuxy-blur` | off | Native blur behind the window (macOS; ignored elsewhere). |
| `@tmuxy-transparency` | on | Off: opaque window, no blur (View ▸ Enable Window Transparency). |
| `@tmuxy-animations` | on | Layout animations: pane morphs, swaps, resizes, float keyframes. |
| `@tmuxy-cursor-blink` | on | Blinking cursor, unless an application asks for a steady one. |
| `@tmuxy-smooth-cursor` | on | The cursor glides to its next place. Off, or with the animations off, it jumps there. |
| `@tmuxy-option-as-meta` | off | On macOS, Option sends Meta (`M-<key>`) for every key instead of typing macOS alternate characters. Ignored elsewhere. |
| `@tmuxy-send-ask` | on | `tmuxy pane send` into another pane asks there first. |
| `@tmuxy-send-allow` | — | Callers (`claude,codex`) and panes (`%3,%5`) that never ask. |
| `@tmuxy-send-allow-into` | — | Programs (`claude,agy`) whose panes a send into never asks for: an agent's prompt. |
| `@tmuxy-confirm-close` | on | Closing a pane or tab asks first while a pane in it is working or waiting for you. |
| `@tmuxy-notify` | on | Push a notification to the devices that turned them on when a pane needs you or errors. |
| `@tmuxy-tab-overview-cols` | 3 | Cards per row in the "all tabs" view, 1–12. |
| `@tmuxy-gesture-swipe-tabs` | on | Two-finger slide left/right switches tabs, whatever macOS's swipe setting. |
| `@tmuxy-gesture-pinch-zoom` | on | Pinch out zooms a pane, pinch in unzooms it. |
| `@tmuxy-gesture-pinch-overview` | on | Pinch in on an unzoomed tab opens the "all tabs" view. |
| `@tmuxy-native-menus` | on | Desktop app: native menu bar and popups; off keeps the in-app menus. |
| `@tmuxy-size` | smallest | Grid size across clients: `smallest`, `largest`, `latest`, or a fixed `COLSxROWS` (`80x25`). Every size but `smallest` scales each client's grid to fit; a fixed one also keeps its cols/rows when a sidebar opens. |
| `@tmuxy-css-<variable>` | — | One CSS variable, see above. |
| `@tmuxy-icon-<process>` | — | The icon a pane running `<process>` wears: one or two ASCII characters (`'$'`, `'>_'`) or an SVG in `icons/` (`claude.svg`), drawn in the text's colour. Claude Code, Antigravity and Codex have their own. |

## Your own `~/.tmux.conf`

tmuxy starts tmux with its own config, so your prefix, status line and
plugins are not loaded by default. To bring them in:

    tmuxy config use-tmux-conf on

That sources `~/.tmux.conf` after tmuxy's defaults and before your
`tmuxy.conf`, then re-applies `tmuxy.essentials.conf` on top: your settings win
except where they would stop tmuxy working. It takes effect the next time
tmuxy connects to its tmux server.

## Extended keys

A program that asks for them (an editor, a coding agent) can tell Shift+Enter
and Ctrl+Enter from Enter; a shell, which asks nothing, gets the usual bytes.
To turn them off (tmux 3.5 and later), in `tmuxy.conf`:

    set -s extended-keys off

A program already running keeps what it had until it asks again.

## The layout

Which items the menus, the status line, the top bar, the tabs, the pane
headers, the overview cards and the sidebars hold, in order, comes from
layout files merged by id: `ui.defaults.toml` in the data dir, each plugin's
`[ui]`, then the app's own changes (key `ui` of `tmuxy.state.json`), then your
`ui.toml`, which wins. Each holds `[areas.<area>]` tables (`items` replaces a
list, `hide` and `add` change it) and `[items.<id>]` tables.
`ui.defaults.toml` lists every built-in by id, and defines a few `text` items
it places nowhere: a clock, a window list, the pane's state and its command.

View > Customize… lists every area, what it holds and what it could take:
hide, show, reorder, move an item to another area, reset one area or all. It
writes the app's layer, as `tmuxy ui hide`, `move` and `reset` do. What
`ui.toml` sets says "set in ui.toml" there and has no buttons.

A preset is a whole look. tmuxy ships `core:minimal` (no status line, a bare
top bar), `core:tmux-classic` (session, window list, host and clock in the
status line) and `core:cockpit` (inbox counts and pane state first); a plugin
can ship more. `tmuxy preset apply core:minimal` writes the app's layer, and
`tmuxy ui reset` undoes it.

| Command | Does |
| --- | --- |
| `tmuxy ui show [--origin]` | The resolved layout; `--origin` names the file that set each value |
| `tmuxy ui items` | Every item: id, kind, source, the areas it is in |
| `tmuxy ui hide <item> [--area A]`, `unhide`, `move <item> --area A` | Change the app's layer; refused for what `ui.toml` sets |
| `tmuxy ui reset [area]` | Forget the app's changes |
| `tmuxy ui actions` | Every action an item can name, with its key |
| `tmuxy ui context [--pane %N]` | The keys a `when` reads, as tmux knows them |
| `tmuxy ui run <action> [key=value…]` | Run an action in the attached app; a tmux `bind-key … run-shell` can call it |
| `tmuxy ui schema` | The JSON Schema of `ui.toml` |
| `tmuxy preset list`, `apply <name>`, `export <name>` | The looks on offer, applied or written as a plugin |
| `tmuxy config check` | Every problem in `ui.toml`, with its line and the nearest valid name |

tmuxy never writes `ui.toml`. A save applies within a second; a file that does
not parse changes nothing, and the app says why.

## Changing the layout

The loop an agent follows when asked to change the chrome:

| Step | Do |
| --- | --- |
| See what exists | `tmuxy ui items --json` (every item, its kind, its areas) and `tmuxy ui actions --json` (every action an item can name) |
| Learn the shape | `tmuxy ui schema`; `tmuxy ui show --origin` says who set what |
| Edit | `ui.toml` in the config dir. Define only `user.` ids; change any id's keys. |
| Check | `tmuxy config check --json`: each problem with its line and the nearest valid name |
| Look | The app redraws within a second. `tmuxy ui explain` shows an `exec` item's runs. |
| Undo | Delete the lines you added; `tmuxy ui reset` forgets what the app or a preset changed |

Trust: an `exec` item and a panel's command run as the user, in the config
dir, with the trust `tmuxy.conf` has. Write one only when asked, and say what
it runs. A layout with no `exec` runs nothing.

Three worked examples, each a `ui.toml`:

| Want | Tables |
| --- | --- |
| A repo's git branch in the status line | `[items."user.branch"]`: `kind = "exec"`, `exec = ["git", "-C", "/path/to/repo", "branch", "--show-current"]`, `interval = 10`. `[areas."status.right"]`: `add = [{ id = "user.branch", first = true }]` |
| Debug out of the app menu | `[areas."menu.app"]`: `hide = ["core.menu.debug"]` |
| A list panel in the right sidebar | `[items."user.todo"]`: `kind = "panel"`, `view = "list"`, `title = "Todo"`, `exec = ["./todo.sh"]`. `[areas."sidebar.right"]`: `add = ["user.todo"]`. The script prints one JSON array of rows, each with a `label` and optionally an `action` and `args`. |

## Applying a change

| You changed | What applies it |
| --- | --- |
| a file in `themes/`, `custom.css` | nothing — saving the file repaints every open window |
| `tmuxy.conf` | saving the file, or `tmuxy config reload` — the whole chain is re-sourced |
| `ui.toml` | saving the file |
| the theme or mode | the Theme menu, or `set -g @tmuxy-theme <name>` in `tmuxy.conf` (a pin) |
| `use-tmux-conf` | the next connect to tmuxy's tmux server |

## Starting over

`tmuxy config init` writes the starter `tmuxy.conf` into the config dir when
there is none (it never overwrites one). tmuxy itself writes it only on the
very first run, so a `tmuxy.conf` you deleted stays deleted and tmuxy runs on
its defaults.
