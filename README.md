> [!WARNING]
> _This project is under active development. Not ready for production. See [docs/SECURITY.md](docs/SECURITY.md)._

# tmuxy

The missing tmux GUI you didn't know you needed.

![Claude Code fixes a failing test in a tmuxy pane. When it asks to edit a file, a warning sign lights up on its pane header, its tab and the status line. One click on the warning jumps to Claude, the edit is approved, and the test passes.](https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/hero.gif)

**[Try it in your browser](https://tmuxy.sh)**, nothing to install. Or jump to [install](#install).

## what you get

- **Agent-friendly**: AI agents already love tmux. tmuxy shows which one needs you, and one click takes you there.
- **Beginner-friendly**: Do you know what `<prefix> %` does? Me neither! tmuxy won't judge you for using the mouse and the menus.
- **Mobile-friendly (Experimental)**: Start something on your laptop, pick it up from your phone's browser. No app required.
- **Web-friendly**: Pane groups, floating panes, images and live markdown previews.
- **Still tmux**: Every pane is a real tmux pane. Quit tmuxy, run `tmux -L tmuxy attach`, and everything is still there.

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

## install

You need **tmux 3.2 or newer** (3.3+ recommended). Homebrew installs it for you.

```bash
brew install --cask flplima/tap/tmuxy   # macOS
brew install flplima/tap/tmuxy          # Linux
```

Or get a DMG, `.deb` or AppImage from the [Releases page](https://github.com/flplima/tmuxy/releases). The Linux AppImage needs FUSE, see [Installation](https://github.com/flplima/tmuxy/wiki/Installation).

## start

```bash
tmuxy                 # the desktop app
tmuxy server          # the web app, on http://localhost:9000
tmuxy agent install   # hooks and a skill for Claude Code, Codex and others
```

Whoever reaches the web app gets a shell as you. Read [Remote Access](https://github.com/flplima/tmuxy/wiki/Remote-Access) before you open it to another device.

## go deeper

| I want to...                          | Read                                                                                                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Learn the basics                      | [Quick Start](https://github.com/flplima/tmuxy/wiki/Quick-Start)                                                     |
| Find the tmux sessions I already have | [Coming from tmux](https://github.com/flplima/tmuxy/wiki/Coming-from-tmux)                                           |
| Work with coding agents               | [AI Agents](https://github.com/flplima/tmuxy/wiki/AI-Agents), [MCP](docs/MCP.md), [permissions](docs/PERMISSIONS.md) |
| Open a remote box over SSH            | [Remote Access](https://github.com/flplima/tmuxy/wiki/Remote-Access)                                                 |
| Use it on my phone                    | [Phone and Tablet](https://github.com/flplima/tmuxy/wiki/Phone-and-Tablet)                                           |
| See every key and command             | [Keybindings](https://github.com/flplima/tmuxy/wiki/Keybindings), [CLI](docs/CLI.md)                                 |
| Make it mine                          | [Configuration](https://github.com/flplima/tmuxy/wiki/Configuration), [Customization](docs/CUSTOMIZATION.md)         |
| Know how it works                     | [Architecture](docs/ARCHITECTURE.md)                                                                                 |
| Know what it sends over the network   | [Telemetry](docs/TELEMETRY.md) (there is none)                                                                       |

Any contribution is welcome! Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## license

[MIT](LICENSE)
