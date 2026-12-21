> [!WARNING]
> _This project is under active development. Not ready for production. See [docs/SECURITY.md](docs/SECURITY.md)._

# tmuxy

The missing tmux GUI you didn't know you needed.

![Claude Code fixes a failing test in a tmuxy pane. When it asks to edit a file, a warning sign lights up on its pane header, its tab and the status line. One click on the warning jumps to Claude, the edit is approved, and the test passes.](https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/hero.gif)

**[Try it in your browser](https://tmuxy.sh)**, nothing to install. Or jump to [install](#install).

## why?

tmux is the best tool for agent-driven development, but it lacks a good UX.
**tmuxy** fixes that by adding an interface layer with a smoother UX on top of tmux, accessible from anywhere.

- **Agent-friendly**: AI agents already love tmux. Why create a new tool? Instead, tmuxy shows which agent needs you, on its pane, its tab and the status line, and one click takes you there.
- **Beginner-friendly**: Do you know what `<prefix> %` does? Me neither! tmuxy won't judge you for using the mouse and the system menus.
- **Mobile-friendly (Experimental)**: Combines the tmux power of detachable sessions with the convenience of the browser. Start something on your laptop, pick it up from your phone. No app required. (A VPN is highly recommended)
- **Web-friendly**: Built on web technologies to unlock richer interfaces. Pane group tabs, pane floats, image rendering, live markdown previews, while behind the scenes it's still tmux!

## see it work

<table>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/mouse.gif" alt="Right-click a pane and pick Split Pane Right, drag a divider, drop a pane on a group header, drag one to the tab strip, then open the tab overview."><br><b>No <code>&lt;prefix&gt; %</code> needed</b>: split, resize, group and move panes with the mouse.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/phone.gif" alt="Claude Code on a laptop asks to run the tests. The same tmuxy session on a phone shows the warning, and a tap on the Enter key approves it."><br><b>Laptop to phone</b>: an agent asks on the laptop, you answer from the phone.</td>
</tr>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/team.gif" alt="Claude Code is asked for an agent team. Its tmux teammate mode splits two panes, each teammate works in its own pane, then they report back to the lead."><br><b>Claude Code teammates</b>: its tmux teammate mode splits real panes, and tmuxy draws them.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/preview.gif" alt="tmuxy open plan.md shows a live preview with a mermaid diagram. Claude adds a step to the plan and the preview follows. Then a chart image is drawn right in a pane."><br><b>More than text</b>: live markdown and mermaid previews, and images in a pane.</td>
</tr>
</table>

## agents

tmuxy gives your coding agent eyes and hands in your session, without stealing focus.

| You ask | Your agent does |
| --- | --- |
| "Open the dev server beside me" | Starts it in a labelled pane you can scroll and type into (`tmuxy pane run --split right --label dev -- npm run dev`). |
| "Run the tests and tell me when they finish" | Runs them in a visible pane and waits for the exit code (`tmuxy pane run --wait -- npm test`). |
| "Ask me before typing into my shell" | Shows an approval prompt on that pane first (`tmuxy pane send -t`). Add `permissions.json` to block commands like `Send(rm *)` without asking. |
| "Check with me before deploying" | Pops a question over the pane on desktop, browser and phone (`tmuxy pane ask`). |
| "Show me the plan as you write it" | Opens a live markdown or mermaid preview that follows edits (`tmuxy open plan.md`). |
| "Spin up a helper to fix the tests" | Starts another agent in its own pane, waits for it, and reads back its report (`tmuxy agent start`, `agent wait`, `pane report`). |
| "Ping me when an agent needs me" | Lights up the pane, tab, status line and inbox (`prefix A`). `prefix U` jumps straight there, and `tmuxy server` can push a notice to your phone. |

One command sets up hooks and the tmuxy skill for Claude Code, Codex and Antigravity (plus the skill for OpenCode, Pi and Crush):

```bash
tmuxy agent install
```

For any other MCP client (Cursor, Zed, or anything that speaks Streamable HTTP), run `tmuxy server` and point it at `/mcp`:

```bash
tmuxy mcp              # prints http://127.0.0.1:9000/mcp
tmuxy mcp --read-only  # eyes, no hands
```

More in [docs/MCP.md](docs/MCP.md) and [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

## how it works

A Rust backend connects to tmux via [control mode](https://github.com/tmux/tmux/wiki/Control-Mode) and streams the terminal state to the frontend.

There are two ways to use tmuxy: the **Web App mode** and the **Desktop App mode**.
In the web app, communication happens via HTTP/SSE. It is fast, I promise you. But it's even faster if you use the desktop app (built with Tauri), that skips the network layer and talks to the same Rust core through IPC.

```
       ┌──────────────┐
       │     tmux     │
       │(control mode)│
       └──────┬───────┘
              │
       ┌──────▼───────┐
       │ rust backend │
       └─┬──────────┬─┘
       HTTP        IPC
         │          │
  ┌──────▼────┐ ┌───▼───────┐
  │  browser  │ │ tauri app │
  └───────────┘ └───────────┘
```

## install

tmuxy drives a real tmux, so it needs **tmux 3.2 or newer** (**3.3+ recommended**, `tmux -V`). On 3.2, tmuxy still runs but warns once at startup or attach about a tmux server crash under `remain-on-exit`. Homebrew and the `.deb` install it for you, and the app tells you at launch if it is missing or too old.

### macOS

```bash
brew install --cask flplima/tap/tmuxy
```

The desktop app is signed and notarized by Apple, so it opens without a
Gatekeeper warning — whether you install it with the cask or download the DMG
from the [Releases page](https://github.com/flplima/tmuxy/releases).

### Linux

Homebrew casks are macOS-only, so on Linux install the formula (no `--cask`):

```bash
brew install flplima/tap/tmuxy
```

This installs the AppImage as the `tmuxy` command. Running it needs FUSE
(`libfuse2` on Debian/Ubuntu) at runtime.

Run `tmuxy` once and it adds itself to the applications menu, so the GUI is
launchable without the terminal from then on. Set `TMUXY_NO_DESKTOP_ENTRY=1`
to skip that.

Prefer a native package? Grab the `.deb` or `.AppImage` directly from the
[Releases page](https://github.com/flplima/tmuxy/releases).

## running tmuxy

### Desktop App

Launch `tmuxy` from your applications menu or terminal. macOS and Linux only.

A few things exist only here, because a browser tab is not given them: trackpad gestures (two-finger slide between tabs, pinch to zoom), several windows on one session, window styles and the native menu bar, other servers in the session menu. The full list, with the reason for each, is [docs/DESKTOP.md](docs/DESKTOP.md).

### remote box over ssh

You do not need tmuxy on a remote machine. Any host with SSH and **tmux 3.2 or newer** (`tmux -V`) works out of the box from the desktop app.

1. Open the desktop app.
2. Open the session menu and pick **Connect over SSH…**, or run this in a pane:

```bash
tmuxy session connect user@host
# pass --socket default to attach to your existing tmux server there
```

It checks SSH and `tmux -V`, saves the server under _Servers_ in the session menu, and attaches. Want a separate OS window for that host instead? Open a new window (`Cmd+N` on macOS, `Ctrl+Shift+N` on Linux) and fill in **Another machine over SSH**.

### Web App (Headless / Remote)

Start the server on loopback (`127.0.0.1:9000` by default):

```bash
tmuxy server                # start background server on port 9000
tmuxy server status         # view status and port
tmuxy server stop           # stop the running server
```

Open `http://localhost:9000` in any browser. Need a remote box from a browser or your phone? Run `tmuxy server` there behind an SSH tunnel (`ssh -NL 9000:localhost:9000 user@host`) or set a password with `TMUXY_PASSWORD=... tmuxy server --host 0.0.0.0` (see [docs/SECURITY.md](docs/SECURITY.md)).

### what restarts when you upgrade

Nothing on the tmux side. tmux stays up in its own process, so your running programs keep going. Upgrading the desktop app or restarting `tmuxy server` only restarts tmuxy, and it reattaches to the same sessions.

### Where are my existing tmux sessions?

They are still there — tmuxy just isn't looking at them yet.

tmuxy runs tmux on a **socket of its own** (`tmuxy`), not the one your bare
`tmux` command uses. That is deliberate: it means tmuxy cannot disturb the
session you are working in, and an update or a crash cannot take your real work
with it.

The first time tmuxy starts while your own tmux server has sessions, it tells
you so, once.

To point it at your own tmux server instead:

- **Desktop app** — the session menu lists **my tmux** under _Servers_ whenever
  that server has sessions. Pick it, or take the offer in that first notice;
  the app reconnects in place.
- **Web** — the server binds its socket at launch, so tell it at launch:

  ```bash
  TMUX_SOCKET=default tmuxy server
  ```

Attaching to your own server applies only the settings tmuxy cannot work
without — it will not touch your prefix, your status line or your bindings
there. It does set eight options on that server (`escape-time`,
`history-limit`, `default-terminal`, `terminal-overrides`, `destroy-unattached`,
`exit-empty`, `focus-events`, `set-clipboard`), turns `mouse` and `set-titles`
on for the session it shows, and adds its command aliases. Your own `~/.tmux.conf` is not loaded on tmuxy's own socket by default
either; `tmuxy config use-tmux-conf on` changes that (see
[docs/TMUX.md](docs/TMUX.md)).

### Keybindings & CLI Overview

Without the prefix:

| Keybinding                    | Action                              |
| ----------------------------- | ----------------------------------- |
| `Ctrl+H/J/K/L`                | Move to the pane left/down/up/right |
| `Ctrl+←/↓/↑/→`                | The same, with arrow keys           |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab                 |
| `Ctrl+1`…`9`                  | Go to tab 1…9                       |
| `Ctrl+0`                      | Show every tab (Tab Overview)       |
| `Ctrl+Shift+K`                | Command palette                     |
| `Ctrl` / `Cmd` `+` `-`        | Font size (`Cmd+0` resets it)       |
| `Ctrl+Shift+A`                | Select the pane's scrollback        |
| `Ctrl+Shift+C`                | Copy the selection                  |
| `Ctrl+Shift+V`                | Paste                               |
| `Ctrl+Shift+N`                | New window (desktop app)            |
| `Ctrl+Shift+1`…`9`            | Focus window 1…9 (desktop app)      |

On macOS the last five are the `Cmd` shortcuts you would expect: `Cmd+A`,
`Cmd+C`, `Cmd+V`, `Cmd+N` and `Cmd+1`…`9`, and the palette is `Cmd+K`. A _window_ here is an OS window — several can
watch one session, each on its own tab (Window ▸ New Window).

With the prefix (`Ctrl+a`):

| Keys             | Action                                                                   |
| ---------------- | ------------------------------------------------------------------------ |
| `-` / `"`        | Split below                                                              |
| `\|` / `\` / `%` | Split to the right                                                       |
| `c`              | New tab                                                                  |
| `p`              | PANE mode (below)                                                        |
| `t`              | TAB mode (below)                                                         |
| `s` / `S`        | Open the tree / the pinned terminal; the same key again docks it (`s s`) |
| `=`              | Add a pane to the current pane's group                                   |
| `H/J/K/L`        | Resize the pane                                                          |
| `<` / `>`        | Swap with the previous / next pane                                       |
| `z`              | Zoom / unzoom                                                            |
| `?`              | Every key, table by table                                                |
| `P`              | Command palette (for a browser that keeps `Ctrl+Shift+K` to itself)      |
| `g`              | Go to a session, tab or pane by name                                     |

The command palette searches every menu item and every session, tab and pane:
type a few letters, `↑`/`↓` (or `Ctrl+N`/`Ctrl+P`, `Ctrl+J`/`Ctrl+K`) to move,
`Enter` to run, `Esc` to close. `prefix g` lists only the places to go; typing
`>` there brings the actions back. A name no session has can become one from
the same box.

`tmuxy keymap` lists every binding with the file and line it comes from, the
defaults your `tmuxy.conf` replaced, and your own plugin's actions and verbs:
`tmuxy keymap --table prefix t` says where `prefix t` comes from.

A sidebar opens over the panes; pressing its key again while it is open docks
it beside them, and again frees it. In PANE and TAB mode one plain letter runs
its action and returns to normal (`Esc` leaves without running anything), and the
status line names the mode.

| PANE (`p`) | Action                       | TAB (`t`) | Action                    |
| ---------- | ---------------------------- | --------- | ------------------------- |
| `h/j/k/l`  | Focus left/down/up/right     | `h` / `l` | Previous / next tab       |
| `H/J/K/L`  | Resize                       | `c`       | New tab                   |
| `-` / `\|` | Split below / right          | `,`       | Rename                    |
| `x`        | Close                        | `x`       | Close                     |
| `z`        | Zoom / unzoom                | `1`…`9`   | Go to tab 1…9             |
| `s` / `S`  | Stack a new row / toggle it  | `<` / `>` | Move the tab left / right |
| `=`        | Add to the group             | `o`       | Show every tab            |
| `<` / `>`  | Swap with previous / next    |           |                           |
| `f` / `b`  | New float / break to a tab   |           |                           |
| `m` / `,`  | Mark / rename                |           |                           |
| `g`        | Join a pane from another tab |           |                           |

Everything is also reachable from a shell through the `tmuxy` CLI
(`tmuxy --help` lists it all):

```bash
tmuxy pane split -h              # split the current pane to the right
tmuxy pane float htop            # run a command in a float; it closes when htop exits
tmuxy pane group add             # add a pane to the current pane's group
tmuxy pane group move %4 0       # move a group member to the front
tmuxy pane group all             # every pane in the tab into one group
tmuxy pane group ungroup         # ...and back out into splits
tmuxy pane send -t %3 make Enter # type into %3; the user allows it there first
tmuxy pane ask "Deploy?"         # ask the person over this pane, on every client; prints Yes or No
tmuxy session save               # snapshot the session (restored on the next start)
tmuxy widget tree                # the session/tab/pane tree, as a pane
tmuxy open notes.md              # preview a markdown file or a page, following it as it changes
```

### Your own status line and bars

The status line at the bottom reads `~/.config/tmuxy/ui.toml`: move or hide
its parts, and add your own. A `text` item is a tmux format, an `exec` item a
script the server runs on an interval, and any script can push a value:

```toml
[areas."status.right"]
hide = ["core.status.host"]
add = [{ id = "user.path", first = true }, "user.battery", "user.build"]

[items."user.path"]
kind = "text"
text = "#{pane_current_path}"

[items."user.battery"]
kind = "exec"
exec = ["./battery.sh"]   # in the config dir; prints a line or {"text": ..., "class": ...}
interval = 30

[items."user.build"]
kind = "text"
```

```bash
tmuxy ui set user.build --text "build ok" --class ok   # every app shows it at once
tmuxy ui explain                                        # what each item shows, its runs and failures
```

The top bar, the tabs, the pane headers and the overview cards read the same
file. A `text` item in a tab or a pane header is expanded for that tab or pane:

```toml
[areas."topbar.actions"]
hide = ["core.topbar.latency"]

[areas."pane-header.right"]
add = [{ id = "user.where", first = true }]

[areas."tab.right"]
add = ["user.zoomed"]

[items."user.where"]
kind = "text"
text = "#{pane_current_path}"

[items."user.zoomed"]
kind = "text"
text = "Z"
when = "tab.zoomed"
```

[docs/CUSTOMIZATION.md](docs/CUSTOMIZATION.md) has the rest.

## getting started (development)

```bash
git clone https://github.com/flplima/tmuxy.git
cd tmuxy
bin/sandbox build && bin/sandbox up my-task
bin/sandbox claude my-task
# I strongly recommend a sandbox, unless you don't mind your agent
# messing with your host tmux sessions while vibe coding

# From here, ask your AI agent for help.
# Good luck!
```

The same `.devcontainer/` works in three places:

| Where                  | How it starts                  | Credentials                                     |
| ---------------------- | ------------------------------ | ----------------------------------------------- |
| `bin/sandbox` (agents) | `bin/sandbox up <slug>`        | None; work leaves through `bin/sandbox collect` |
| VS Code Dev Containers | "Reopen in Container"          | Named volumes; log in once inside               |
| GitHub Codespaces      | "Create codespace" on the repo | Injected by Codespaces                          |

No script hardcodes a workspace path — each derives the repo root from its own
location — so the workspace may live wherever the host puts it. Codespaces
ignores `runArgs` and the credential volumes; the scripts that maintain those
no-op when `$CODESPACES` is set. Enable **prebuilds** for the repo before using
Codespaces in anger: the image builds tmux and the Rust toolchain from source
and is slow cold.

GitHub Copilot's cloud coding agent uses neither — it bootstraps from
`.github/workflows/copilot-setup-steps.yml`.

Want to contribute? Read [CONTRIBUTING.md](CONTRIBUTING.md).

## license

[MIT](LICENSE)

The demo at [tmuxy.sh](https://tmuxy.sh) runs Linux in the browser on
[v86](https://github.com/copy/v86).
