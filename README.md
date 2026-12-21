# tmuxy

The missing tmux GUI you didn't know you needed.

![Claude Code fixes a failing test in a tmuxy pane. When it asks to edit a file, a warning sign lights up on its pane header, its tab and the status line. One click on the warning jumps to Claude, the edit is approved, and the test passes.](https://raw.githubusercontent.com/flplima/tmuxy/db8925fd54d584c1a8a6aecb04ef5633416ec0db/hero.gif)

## install

You need **tmux 3.2 or newer** (3.3+ recommended).

```bash
brew install --cask flplima/tap/tmuxy   # macOS
brew install flplima/tap/tmuxy          # Linux
```

Other options are on the [Releases page](https://github.com/flplima/tmuxy/releases).

On Windows? There is no build yet, and I'd love some help with it: [Build tmuxy for Windows](https://github.com/flplima/tmuxy/issues/155).

Just curious? [Try it in your browser](https://tmuxy.sh), nothing to install.

## why?

tmux is the best tool for agent-driven development, but it lacks a good UX.
**tmuxy** fixes that by adding an interface layer with a smoother UX on top of tmux, accessible from anywhere.

- **Agent-friendly**: AI agents already love tmux. tmuxy shows which one needs you, and one click takes you there.
- **Beginner-friendly**: Do you know what `<prefix> %` does? Me neither! tmuxy won't judge you for using the mouse and the menus.
- **Mobile-friendly**: Start something on your laptop, pick it up from your phone's browser. No app required.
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

## start

```bash
tmuxy                 # the desktop app
tmuxy server          # the web app, on http://localhost:9000
tmuxy agent install   # hooks and a skill for Claude Code, Codex and others
```

> [!WARNING]
> Whoever reaches the web app gets a shell as you. Read [Remote Access](https://github.com/flplima/tmuxy/wiki/Remote-Access) before you open it to another device.

## go deeper

- New here? Start with the [Quick Start](https://github.com/flplima/tmuxy/wiki/Quick-Start).
- Already have tmux sessions? See [Coming from tmux](https://github.com/flplima/tmuxy/wiki/Coming-from-tmux).
- Running coding agents? Read [AI Agents](https://github.com/flplima/tmuxy/wiki/AI-Agents), [MCP](docs/MCP.md) and [permissions](docs/PERMISSIONS.md).
- Use it from [another machine](https://github.com/flplima/tmuxy/wiki/Remote-Access) or [your phone](https://github.com/flplima/tmuxy/wiki/Phone-and-Tablet).
- Every [key](https://github.com/flplima/tmuxy/wiki/Keybindings) and every [command](docs/CLI.md).
- Make it yours with [themes and options](https://github.com/flplima/tmuxy/wiki/Configuration) or [your own layout](docs/CUSTOMIZATION.md).
- Under the hood: [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md) and [telemetry](docs/TELEMETRY.md) (there is none).

Any contribution is welcome! Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## license

[MIT](LICENSE)

<sub>⚠️ This is an experimental project, use at your own risk.</sub>
