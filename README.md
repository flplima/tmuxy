# tmuxy

The missing tmux GUI you didn't know you needed.

**tmuxy** is an open source GUI and web UI for tmux. It runs as a desktop app on macOS and Linux, or in any browser, your phone's included.

![A laptop and a phone side by side, both showing the same tmuxy session. A task typed to Claude Code on the laptop appears on the phone as it is typed. Claude's edit is approved with a tap on the phone, the next one on the laptop, and a tap on a tab on the phone switches both screens.](https://raw.githubusercontent.com/flplima/tmuxy/bf1a7334aa0de5a4ea523b85a62f71934091a9fb/hero.gif)

## install

You need **tmux 3.2 or newer** (3.3+ recommended).

```bash
brew install --cask flplima/tap/tmuxy   # macOS
brew install flplima/tap/tmuxy          # Linux

# optional: hooks and a skill for Claude Code, Codex and others
tmuxy agent install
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
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/needs-you.gif" alt="Claude Code works in one tab while you watch another. When it asks to edit a file, a warning lights up on its tab and on the status line. One click on the tab goes there, and the edit is approved."><br><b>See who needs you</b>: a warning on the tab of the agent that asks, one click away.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/preview.gif" alt="Claude Code adds a step to plan.md. Beside it, the markdown preview follows, and the mermaid diagram grows a new branch."><br><b>Live previews</b>: markdown and mermaid, updating while the agent writes.</td>
</tr>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/team.gif" alt="Claude Code is asked for an agent team of two. Its tmux teammate mode splits two panes, and each teammate works in its own."><br><b>Claude Code teammates</b>: its tmux teammate mode splits real panes, and tmuxy draws them.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/mouse.gif" alt="Right-click a pane and pick Split Pane Right, drag the divider, split again from the menu, then open the tab overview."><br><b>No <code>&lt;prefix&gt; %</code> needed</b>: split, resize and look over your tabs with the mouse.</td>
</tr>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/float.gif" alt="An animated picture draws in a pane. Then a floating pane opens over the layout, runs the tests and closes."><br><b>More than text</b>: pictures in a pane, and floating panes on top.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/flplima/tmuxy/10aef89b68325e30748d17c326382f5e3794d771/still-tmux.gif" alt="tmuxy is quit from its menu. In a plain terminal, tmux -L tmuxy attach shows the same panes, still running."><br><b>Still tmux</b>: quit tmuxy, attach with plain tmux, and every pane is still running.</td>
</tr>
</table>

## plugins

Plugins add menu actions, keys, themes and commands to tmuxy. A plugin is a folder with a manifest and a few scripts, in any language.

```bash
tmuxy plugin search                          # everything in the index
tmuxy plugin install flplima/tmuxy-mini      # from GitHub
```

Plugins run as you, with no sandbox. tmuxy shows what one can do and asks before it installs, so read the code first.

| plugin                                              | what it does                      |
| --------------------------------------------------- | --------------------------------- |
| [tmuxy-mini](https://github.com/flplima/tmuxy-mini) | Fit twice as much in a tmuxy pane |

Want to write one? This makes a working plugin, with a test and the steps to publish it:

```bash
tmuxy plugin new hello
tmuxy plugin install --path tmuxy-hello      # a live link: your edits apply at once
tmuxy plugin action hello:hello              # or right-click a pane, Plugins
```

Add the `tmuxy-plugin` topic to its GitHub repository and it shows up in the search. The [plugin guide](https://github.com/flplima/tmuxy/wiki/Plugins) has the rest.

## go deeper

- New here? Start with the [Quick Start](https://github.com/flplima/tmuxy/wiki/Quick-Start).
- Already have tmux sessions? See [Coming from tmux](https://github.com/flplima/tmuxy/wiki/Coming-from-tmux).
- Running coding agents? Read [AI Agents](https://github.com/flplima/tmuxy/wiki/AI-Agents), [MCP](docs/MCP.md) and [permissions](docs/PERMISSIONS.md).
- Use it from [another machine](https://github.com/flplima/tmuxy/wiki/Remote-Access) or [your phone](https://github.com/flplima/tmuxy/wiki/Phone-and-Tablet).
- Every [key](https://github.com/flplima/tmuxy/wiki/Keybindings) and every [command](docs/CLI.md).
- Make it yours with [themes and options](https://github.com/flplima/tmuxy/wiki/Configuration) or [your own layout](docs/CUSTOMIZATION.md).
- Under the hood: [architecture](docs/ARCHITECTURE.md) and [telemetry](docs/TELEMETRY.md) (there is none).

Any contribution is welcome! Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## license

[MIT](LICENSE)

> [!WARNING]
> This is an experimental project, use at your own risk. Whoever reaches the web app (`tmuxy server`) gets a shell as you. Read [docs/SECURITY.md](docs/SECURITY.md) before you open it to another device.
