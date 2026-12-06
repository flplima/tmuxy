# Telemetry and Network Connections

**tmuxy collects no telemetry.** The server, the desktop app and the CLI send
nothing about you, your machine or your sessions to us or to anyone else: no
analytics, no crash reports, no usage counters, no update check. Every
connection tmuxy makes is listed below, with what starts it and how to stop it.

This page covers tmuxy itself. The programs you run in its panes make their own
connections, which tmuxy neither sees nor controls. The website at
[tmuxy.sh](https://tmuxy.sh) is a separate thing and has a section of its own
(it does use analytics). If something here is wrong, or a connection is missing,
treat it as a bug and open an issue.

## The app (server, desktop, CLI)

| What connects | When | To where | What is sent | How to turn it off |
| --- | --- | --- | --- | --- |
| The web server listens | While `tmuxy server` runs | Inbound on `127.0.0.1:9000` by default (`--host`, `--port`) | It serves the UI, the state stream (`/events`: everything the session shows) and takes commands and keystrokes (`/commands`, `/api/*`), MCP calls (`/mcp`) and a browser client's trace events (`/trace`) | Do not run `tmuxy server`, or keep the loopback default; see [SECURITY-NETWORK.md](SECURITY-NETWORK.md) |
| The browser UI talks to the server it came from | While a tab of the web UI is open | The same origin that served it | Keystrokes, commands, its viewport size; the trace, only when tracing is on (below) | Close the tab |
| The desktop app | Never, on its own | Nowhere: it serves no HTTP and talks to tmux over a local socket | Nothing | Nothing to turn off |
| A remote server over SSH | When you attach the desktop app to a saved SSH server | The host you added, through your own `ssh` and its config | tmux commands and your keystrokes go out; the session's screen comes back | Do not attach one; remove it from `servers.json` in the state directory (`tmuxy config paths` shows where). See [TMUX-CONFIG.md](TMUX-CONFIG.md#remote-servers-over-ssh-desktop-app) |
| `tmuxy session connect <host>` | When you run it (also from the switcher's "Connect over SSH…") | The host you name, through `ssh -o BatchMode=yes` | `true`, `tmux -V` and a session listing, to check the host before saving it | Do not run it |
| A link you click | When you click a link in a pane or a preview | Your default browser opens it (desktop), or the browser follows it (web) | Whatever a browser sends to that site; tmuxy only hands over `http(s)` and `mailto` links | Do not click it |
| A preview opened with `--net` | When you run `tmuxy open --net <file>` and the document references remote resources | The hosts the document names | Whatever the document's images, styles and scripts request | Leave out `--net`: by default a preview fetches nothing remote. See [SECURITY-WIDGETS.md](SECURITY-WIDGETS.md#a-preview-reads-one-file) |
| The trace | When tracing is on: by default in a development build, by your own choice in a release | A local file (`trace.ndjson` in the state directory); a browser client posts its events to its own server's `/trace`, which writes them there | Action names and timings, never what you type or what programs print | It is off unless you turn it on (the Debug menu). See [TRACING.md](TRACING.md) |
| The bug report snippet | Only when you choose Debug ▸ Copy Bug Report Snippet | Your clipboard, nowhere else: you read it and paste it yourself | tmuxy's and tmux's versions, the OS name, web or desktop, the theme and the menu's switches, and how many tabs and panes there are; never a session, tab or pane name, a command, a path, a host or any text | Nothing to turn off: it runs only when chosen |
| Web push notifications | When a pane enters `needs-input` or `error`, or has a reported result (`unread` after a program's `done`) nobody has looked at, and a device turned notifications on (View ▸ Notify When a Pane Needs You) | The push service each device's browser chose — Apple's (`web.push.apple.com`) for an iPhone or Safari, Google's (`fcm.googleapis.com`) for Chrome, Mozilla's for Firefox — which delivers it to that device | The notification (the pane's name, its session and tab, the host name, and what the pane said it waits on: an agent's question, or the command it asks to run), encrypted for that device alone (RFC 8291): the push service sees the device's address and when, not what. The device's subscription and the server's signing key are files in the state directory (`push/`, 0600) | Leave them off on every device, turn a device off in the same menu, or set `@tmuxy-notify off` in tmuxy.conf for all of them. Only `tmuxy server` sends them; the desktop app never does |
| A theme's web font | While the Fallout or Lisa theme is picked | Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`), for VT323 | Whatever a browser sends to fetch a stylesheet and a font: your address and the user agent | Pick another theme, or copy the theme into `~/.config/tmuxy/themes/` without its `@import` line. Every other built-in font ships with the app |
| The dev proxy | `tmuxy server --dev` only, a contributor's setup | `localhost:9001` (Vite) | The page requests it forwards | Do not pass `--dev` |
| The WebDriver plugin | Test builds of the desktop app only, built with the `webdriver` feature | Inbound on a local port, which the test runner's `tauri-driver` connects through | WebDriver commands from the test runner | A release build does not contain it |
| The plugin index | `tmuxy plugin install <name>` and `tmuxy plugin search` | `https://raw.githubusercontent.com/flplima/tmuxy/plugin-index/plugins.json`, with `curl` (`tmuxy-core/src/plugins/index.rs`) | The request alone; nothing about you or your plugins | Point `TMUXY_PLUGIN_INDEX` at a local file or your own URL, or install by `owner/repo` or `--path DIR`, which never read the index |
| A plugin's source | `tmuxy plugin install` and `tmuxy plugin update` | `https://github.com/<owner>/<repo>.git`, through your own `git` (`tmuxy-core/src/plugins/source.rs`, `tmuxy-core/src/plugins/fetch.rs`), at exactly the commit the install gate showed | A `git fetch`; your git config applies | Install from a local directory with `--path DIR`, or set `TMUXY_PLUGIN_GIT_BASE` to another base URL. Nothing is fetched without an install or update you ran |

What stays on the machine and is easy to mistake for a connection: the git
branch badges in the tree run `git` locally on the panes' directories and
return nothing for an SSH server; session snapshots, the theme files and the
saved-servers list are local files.

### Updates

tmuxy does not check for updates. Neither the desktop app nor the server asks
anywhere whether a newer version exists. You update it the way you installed
it: `brew upgrade` (Homebrew has analytics of its own, which `brew analytics
off` turns off) or a new download from GitHub Releases.

## The website (tmuxy.sh)

The website is a static page with the demo in it. It runs a copy of tmuxy in a
virtual machine inside your browser tab; that machine has no network.

| What connects | When | To where | What is sent | How to turn it off |
| --- | --- | --- | --- | --- |
| The page and its files | When you open the site | GitHub Pages, which hosts it | Ordinary page requests (IP address, user agent), logged under GitHub's own privacy terms | Do not open the site |
| Google Analytics | On each visit, when the site was built with an analytics id, as the published site is | Google (`googletagmanager.com`, `google-analytics.com`) | A page view, and these events: using the demo, switching its tab (with the tab's name when it is one of the demo's own, `welcome` or `features`, and `custom` otherwise), clicking a pane group in it, copying an install command (with the OS it was for), and clicking the GitHub, releases, DeepWiki or share links | A content blocker, your browser's tracking protection, or Google's opt-out add-on; the demo works the same without it |

The site also serves `/llms-full.txt` and `/search.json`, the docs for
agents: static files from the same host, fetched only by whoever asks for them.

## Related

- [SECURITY-NETWORK.md](SECURITY-NETWORK.md) — where the server listens and how to expose it safely
- [TRACING.md](TRACING.md) — the local trace and its redaction boundary
- [DESKTOP.md](DESKTOP.md) — what only the desktop app does, SSH servers among it
