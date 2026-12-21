> [!WARNING]
> _This project is under active development. Not ready for production. See [docs/SECURITY.md](docs/SECURITY.md)._

# tmuxy

Your tmux, on your desktop, in a browser and on your phone.

![Claude Code fixes a failing test in a tmuxy pane. When it asks to edit a file, a warning sign lights up on its pane header, its tab and the status line. One click on the warning jumps to Claude, the edit is approved, and the test passes.](https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/hero.gif)

**[Try it in your browser](https://tmuxy.sh)**, nothing to install. Or jump to [install](#install).

## why?

tmux already keeps your work alive: long sessions, dev servers, a handful of coding agents. **tmuxy** is a GUI for it, accessible from anywhere.

Every pane you see is a real tmux pane. Close tmuxy and your sessions keep running, one `tmux attach` away.

- **Agent-friendly**: AI agents already love tmux. tmuxy shows which one needs you, on its pane, its tab and the status line. One click takes you there.
- **Beginner-friendly**: Do you know what `<prefix> %` does? Me neither! tmuxy won't judge you for using the mouse and the menus.
- **Mobile-friendly (Experimental)**: Start something on your laptop, pick it up from your phone's browser. No app required. (A VPN is highly recommended)
- **Web-friendly**: Pane groups, floating panes, images and live markdown previews, while behind the scenes it's still tmux!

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

| You ask                                      | Your agent does                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Open the dev server beside me"              | Starts it in a labelled pane you can scroll and type into (`tmuxy pane run --split right --label dev -- npm run dev`).                            |
| "Run the tests and tell me when they finish" | Runs them in a visible pane and waits for the exit code (`tmuxy pane run --wait -- npm test`).                                                    |
| "Ask me before typing into my shell"         | Shows an approval prompt on that pane first (`tmuxy pane send -t`). Add `permissions.json` to block commands like `Send(rm *)` without asking.    |
| "Check with me before deploying"             | Pops a question over the pane on desktop, browser and phone (`tmuxy pane ask`).                                                                   |
| "Show me the plan as you write it"           | Opens a live markdown or mermaid preview that follows edits (`tmuxy open plan.md`).                                                               |
| "Spin up a helper to fix the tests"          | Starts another agent in its own pane, waits for it, and reads back its report (`tmuxy agent start`, `agent wait`, `pane report`).                 |
| "Ping me when an agent needs me"             | Lights up the pane, tab, status line and inbox (`prefix A`). `prefix U` jumps straight there, and `tmuxy server` can push a notice to your phone. |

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

## it's still your tmux

A GUI should never own your sessions. So tmuxy doesn't.

- **Leave any time**: quit tmuxy and attach from any terminal. Your programs never notice.
- **Bring your config**: `tmuxy config use-tmux-conf on` loads your own `~/.tmux.conf`, with its prefix and plugins.
- **Nothing to install on a remote box**: the desktop app needs only SSH and tmux there.
- **No account, no telemetry**: [docs/TELEMETRY.md](docs/TELEMETRY.md) lists every connection tmuxy makes.

```bash
# quit tmuxy, then from any terminal:
tmux -L tmuxy attach
```

Why the `-L tmuxy`? tmuxy keeps its sessions on a tmux socket of its own, so it can't disturb the ones you already have. Want those in tmuxy too? Pick **my tmux** in the session menu, or run `TMUX_SOCKET=default tmuxy server` for the web. [Coming from tmux](https://github.com/flplima/tmuxy/wiki/Coming-from-tmux) says exactly what changes on your server.

## install

You need **tmux 3.2 or newer** (3.3+ recommended, check with `tmux -V`). Homebrew and the `.deb` install it for you.

```bash
# macOS (signed and notarized)
brew install --cask flplima/tap/tmuxy

# Linux (an AppImage, needs FUSE: libfuse2 on Debian/Ubuntu)
brew install flplima/tap/tmuxy
```

Prefer a DMG, `.deb` or `.AppImage`? They are on the [Releases page](https://github.com/flplima/tmuxy/releases). There is no Windows build yet ([help wanted](https://github.com/flplima/tmuxy/issues/155)!).

## use it

### on your desktop

Launch `tmuxy` from your applications menu or a terminal. It's the fastest way to use it, and it has a few things a browser can't do, like trackpad gestures and several windows on one session ([docs/DESKTOP.md](docs/DESKTOP.md)).

### on a remote box

Pick **Connect over SSH…** in the session menu, or run this in a pane:

```bash
tmuxy session connect user@host
# add --socket default to open the tmux sessions you already have there
```

### in a browser

```bash
tmuxy server   # then open http://localhost:9000
```

It listens only on your own machine by default. Whoever reaches that port gets a shell as you, so use a VPN or an SSH tunnel to open it from somewhere else. [Remote Access](https://github.com/flplima/tmuxy/wiki/Remote-Access) has the recipes.

### on your phone

Run `tmuxy server` and put [Tailscale Serve](https://github.com/flplima/tmuxy/wiki/Phone-and-Tablet) in front of it. Add the page to your home screen and tmuxy can notify you when an agent needs an answer.

## the few keys worth knowing

The mouse and the menus are enough. But if you like keys, the prefix is `Ctrl+a`:

| Keys                     | Action                                      |
| ------------------------ | ------------------------------------------- |
| `Ctrl+H/J/K/L`           | Move between panes                          |
| `Ctrl+Tab`, `Ctrl+1`…`9` | Next tab, go to tab 1…9                     |
| `Ctrl+Shift+K` (`Cmd+K`) | Command palette: every action, tab and pane |
| `prefix \|` / `prefix -` | Split right / below                         |
| `prefix c`               | New tab                                     |
| `prefix z`               | Zoom a pane                                 |
| `prefix s`               | Open the tree of sessions, tabs and panes   |
| `prefix ?`               | Every other key                             |

Everything is scriptable too:

```bash
tmuxy pane float htop   # a floating pane, gone when htop exits
tmuxy open notes.md     # a live preview beside your work
tmuxy session save      # a snapshot of your tabs and splits
tmuxy --help            # the rest
```

All the keys are in [Keybindings](https://github.com/flplima/tmuxy/wiki/Keybindings). To change themes, the status line and the bars, see [Configuration](https://github.com/flplima/tmuxy/wiki/Configuration) and [docs/CUSTOMIZATION.md](docs/CUSTOMIZATION.md).

## how it works

A Rust backend talks to tmux through [control mode](https://github.com/tmux/tmux/wiki/Control-Mode), the same way iTerm2 does, and streams the terminal state to a React frontend.

In the browser that happens over HTTP and SSE. It is fast, I promise you. The desktop app (built with Tauri) is even faster: it skips the network and talks to the same Rust core through IPC.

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

When you upgrade or restart tmuxy, tmux stays up in its own process. Your programs keep going and tmuxy reattaches.

## help build it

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

VS Code Dev Containers and GitHub Codespaces work too. Any contribution is welcome! [CONTRIBUTING.md](CONTRIBUTING.md) has a few good places to start.

## license

[MIT](LICENSE)

The demo at [tmuxy.sh](https://tmuxy.sh) runs Linux in the browser on
[v86](https://github.com/copy/v86).
