_Checked against the Rex docs and changelog on 2026-12-23: Rex 1.0, with 1.1 in preview. Tell me if it has moved on._

Rex, from Superlogical, is a terminal and a multiplexer in one. A Rex server holds your sessions, and apps for Mac, iOS and Windows (in beta) show them. tmuxy is a GUI over tmux. Both keep sessions on a server so you can close the window and come back.

Rex's own docs: [superlogical.com/rex/docs](https://www.superlogical.com/rex/docs). Its [changelog](https://www.superlogical.com/rex/changelog) has what the docs don't cover yet.

## Words: Rex to tmuxy

| Rex                                  | tmuxy                                   |
| ------------------------------------ | --------------------------------------- |
| server                               | the tmuxy server, over tmux             |
| client (the Mac, iOS or Windows app) | the desktop app, or a browser           |
| session                              | session                                 |
| window (acts as a tab)               | tab                                     |
| block (a terminal in a split)        | pane                                    |
| `pane.float`                         | float                                   |
| file viewer block (1.1 preview)      | `tmuxy open`; a plugin adds types       |
| session restore                      | snapshots, and `tmuxy session restore`  |
| program status (OSC 7501)            | pane state, from the same protocol      |
| `rex` CLI                            | `tmuxy` CLI                             |
| `init.lua` and `rex.bind`            | `tmuxy.conf` and tmux `bind` lines      |
| agent skill (`rex skill setup`)      | `tmuxy skill`                           |

Both understand OSC 7501, the status protocol. A program that reports it shows up in either tool.

## Keys: Rex to tmuxy

Rex's defaults on macOS use `cmd` and have no prefix. tmuxy uses a `Ctrl+a` prefix and a few keys without it.

| Action             | Rex (macOS default)          | tmuxy                            |
| ------------------ | ---------------------------- | -------------------------------- |
| Split right        | `cmd+d`                      | `prefix \|`                      |
| Split down         | `shift+cmd+d`                | `prefix -`                       |
| New tab            | `cmd+t`                      | `prefix c`                       |
| Close pane         | `cmd+w`                      | `prefix p` then `x`              |
| Close tab          | `alt+cmd+w`                  | `prefix t` then `x`              |
| Focus a pane       | `alt+cmd+arrows`             | `Ctrl+h` `j` `k` `l`             |
| Next, previous tab | `ctrl+tab`, `ctrl+shift+tab` | `Ctrl+Tab`, `Ctrl+Shift+Tab`     |
| Zoom a pane        | `shift+cmd+enter`            | `prefix z`                       |
| Float a pane       | `alt+cmd+enter`              | `prefix p` then `f`              |
| Change session     | `cmd+k`                      | `prefix g`                       |
| Command palette    | `shift+cmd+p`                | `Ctrl+Shift+K`, `Cmd+K` on a Mac |
| Copy mode          | `shift+cmd+c`                | `prefix [`                       |
| Search             | `cmd+f`                      | `/` and `?` in copy mode         |

Mind `cmd+k`. In Rex it changes session. In tmuxy on a Mac it opens the command palette.

## What you gain

- **MIT licensed, with tmux underneath.** Your sessions and `~/.tmux.conf` still work.
- **Nothing to install on remote boxes.** The desktop app connects to bare tmux (3.2+) over SSH, so remote hosts need no tmuxy binary. Rex needs a Rex server there.
- **Linux desktop.** tmuxy has a Linux app. Rex's Linux client isn't out yet, so on Linux it is a server only.
- **A web app.** Any browser reaches a tmuxy server, with a password off loopback.
- **Pane groups.** Several panes share one spot, each with a tab in the header. See [[Panes Groups and Floats]].
- **Web pages in a pane.** `tmuxy open` shows a markdown file or an HTML page, sandboxed and offline by default. A [[Plugins]] plugin can claim a file type, like `.csv`, and show it in a page of its own. Needs a version after 0.1.16. Rex's file viewer draws terminal text. See [[Rich Rendering and Previews]].
- **Safe agent sends.** `tmuxy pane send` asks you first. See [[Send Permissions]].

## What you give up

- **Rex's Lua scripting.** Rex has `rex.bind`, custom actions, event handlers and Lua scripts. tmuxy configures through tmux options, `tmuxy.conf` and [[Plugins]].
- **Custom blocks.** In the 1.1 preview, a Rex pane can hold a file browser, a file viewer, or a block you write in Lua or as your own program. They draw terminal text, and they are not documented yet. tmuxy has no file browser. A [[Plugins]] plugin can show a file type in a page of its own, not as terminal text.
- **A macOS-first key map.** Rex binds `cmd` keys out of the box. tmuxy's defaults are tmux-style, and you add your own binds.
- **Windows and FreeBSD.** Rex has a Windows app in beta, and servers for both. tmuxy builds for macOS and Linux.
- **An iOS app.** Rex for iOS runs on iPhone and iPad. tmuxy reaches a phone through the browser, and that is experimental.
- **Port forwarding.** `rex forward` sends TCP ports through a Rex server, the way `ssh -L` does. With tmuxy you run `ssh -L` yourself.

Rex moves fast. The file browser, the viewer and custom blocks all landed in December 2026.

## What restarts when you upgrade

Because tmux holds your sessions in its own process, upgrading tmuxy never restarts your tmux server. Restart the desktop app or `tmuxy server`, and it reattaches while your running programs keep going.

In Rex it depends on the server. A personal server keeps running the old version until it stops. A shared server restarts, and that ends its programs. Rex then restores the sessions, and a program that can resume, such as Claude Code, comes back. See [Upgrading](https://www.superlogical.com/rex/docs/linux/upgrading) in Rex's docs.

## Run both

A tmuxy pane is a real terminal, so you can use the `rex` CLI from one if a Rex server runs on that machine. A Rex pane can run `tmuxy` commands the same way.

Both keep sessions on a server. Keep one tool per project, so one server owns each session.

## See also

- [[AI Agents]]
- [[Coming from tmux]]
- [[Desktop or Web]]
- [[Remote Access]]
- [[Rich Rendering and Previews]]
