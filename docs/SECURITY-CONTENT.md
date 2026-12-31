# Security: Untrusted Content and Recorded State

What widgets read, session snapshots and hostile pane output. Part of [SECURITY.md](SECURITY.md).

## What a Widget Reads

A preview reads one file and a diff reads one git checkout, each named by tmux, never by the client: [SECURITY-WIDGETS.md](SECURITY-WIDGETS.md).

## Programs tmuxy Runs Itself

tmuxy runs `git` in directories the user merely stands in (a repository's worktrees and their branches, and the worktree a fork is made in). A directory can bring its own `.git` naming programs for git to run, so every such call goes through `tmuxy-core/src/safe_git.rs`: hooks, monitor, pager, filters, diff drivers, credential helpers and transports off, attributes read from the empty tree (from git 2.41), a deadline. It needs git 2.31.

The server also runs the `exec` items of the layout (docs/CUSTOMIZATION.md), on their interval, while a client is attached (`tmuxy-core/src/host/ui_exec.rs`). `ui.toml` defines them, and it gets the trust `tmuxy.conf` gets: it is your file in your config dir, and anyone who can write it can already run anything as you. A plugin's `[ui]` layer defines them too, with the trust its install gate gave it (docs/PLUGINS.md). Each one is an argv run with no shell, with no input, killed at its timeout: a `user.` item's in the config dir, a plugin's in the plugin's own directory with its environment (`run_for` in `ui_exec.rs`). What it prints is untrusted: the client draws it as text, keeps a `class` only when it is one plain word, and never puts it in markup. A `text` item is a tmux format expanded in band; one with `#()`, or with the `E:` or `T:` modifier that expands a pane's title or path as a format again, is refused, as `tmuxy run` refuses them, so a layout cannot run a command through tmux. So is one holding the characters the client separates the items' values with, which it would otherwise strip after the check. `tmuxy ui set` writes only a value, never a command.

## A Session Snapshot Is a Record of the Machine

`tmuxy_core::session_snapshot` writes, on every change to a session's shape,
what it would take to rebuild it: every pane's working directory, the argv of
the program it was running, whatever a program declared through
`@tmuxy-pane-restore`, and — only when asked with `--scrollback` — the text on
its screen. That is a map of what the user was doing, kept on disk.

### Where it is kept

Snapshots live under the state directory (`TMUXY_STATE_DIR`, else the XDG state dir), one directory per tmux socket (`sessions/<socket>/`, since a `tmuxy` session on `tmuxy-dev` is not the one on `tmuxy`), next to the trace, and no route serves them. The directory is `0700` and every snapshot `0600` (`tmuxy_core::private_files`), as are the trace, the desktop log and the app's managed state, whatever the umask. The commands that touch them are `list_snapshots` and `restore_session`. A session reached over ssh (a saved ssh server, or a desktop window attached from the splash page's ssh form) is neither saved nor restored: its socket and name are the local default's, so its snapshots would overwrite the local session's, and a missing local session would come back in the remote's shape offering the remote's commands, or the other way round (X17).

### A restore offers, it does not run

Each pane OFFERS its shell line, never runs it, unless `--run` is given: the line is hung on the pane as an `@tmuxy-ask` question of kind `offer`, shown as a one-line banner, and runs only when the user presses Enter on it or clicks it. Nothing is typed into the shell, so nothing reaches it before the user has read it. A program that was running when the snapshot was taken is not evidence that it should run again; `rm -rf …` was also running. The one exception is tmuxy's own chrome: the left sidebar comes back running its widget (the bundled `tmuxy-widget-tree` script under the data dir), and a Customize pane running its own (`tmuxy-widget-customize`), and only those exact commands, because they are tmuxy's programs, not the user's; anything else a snapshot names for a sidebar is offered like any other command. `tmuxy session restore --run` needs a terminal; a script or an agent gets every command offered.

A restore puts back only the options capture writes (the float and sidebar `@tmuxy-*` window options, a pane's group id and place), never another option a hand-edited file names. A pane's saved scrollback goes into an owner-only file beside the snapshots, and the pane, started again before its shell has run anything, prints that file into its history, removes it and becomes the user's login shell: the lines are bytes printed, never an argument, a format or a command, and there is no limit on how many. A control character in them other than a tab is left out of that file: a capture holds none, and the pane would read one as an escape sequence. A window's name and a pane's folder, which tmux expands as formats where a restore hands them over (`new-session -n` and `-c`, `rename-window`, `split-window -c`), have every `#` doubled: a program can name its window `#(…)`, and a folder can be called anything, yet both come back as text (`session_restore.rs`). A word a program declared through `@tmuxy-pane-restore` is written back onto the restored pane as well as offered, and an offer nobody has answered is saved with the pane, so the next restore offers it again rather than losing it. A sidebar's picked panel comes back as its window tag, an item id and nothing more: the client shows that panel only if the user's layout has it, and runs only what the layout says that panel runs, so a snapshot can choose among the user's own panels but cannot name a program.

### What is recorded, and how a file is read

What `ps` finds in a sidebar (the helper the widget sleeps in) is never recorded, and what it finds elsewhere is held to an age: a foreground program younger than two seconds is a prompt's helper (`git status`, `id -Gn`) as often as a program the user just started, so it is left out and the keeper looks again once that age has passed. While a restore is rebuilding a session the autosave is held, and a shutdown in that window skips its last save: half a session must never become the latest snapshot. A snapshot file that does not parse, or claims a newer format, is logged and ignored and the session starts fresh: it can never stop the server from starting.

## A Pane Opens a URL in Your Browser

Every pane tmuxy runs has `BROWSER` pointing at the `browser` script (`tmuxy-cli/bin/tmuxy/browser`), so a program that opens a URL (Claude Code, `gh`, Python's `webbrowser`) opens it in the browser of whoever uses tmuxy rather than on the machine the pane runs on. Any program in a pane can run it, with any argument, at any moment: left alone that is a pane opening tabs on its own, to pages of its choosing.

| Risk | Mitigation |
| --- | --- |
| A scheme a browser or the OS acts on (`file:`, `javascript:`, a custom handler) | Only what a clicked link may open: http(s) and mailto with nothing a URL must percent-encode (`is_openable_url`), checked by the script, by the host before the event leaves it (`host/runtime/emitter.rs`) and by the client again (`isOpenableUrl`). |
| Tabs opened with nobody there | The client opens a URL directly only within five seconds of a click or key in the app (Chrome's transient user activation lasts about as long), and one URL per interaction. Otherwise, and whenever `navigator.userActivation` says a popup blocker would refuse the tab, it shows the URL in a notice with an Open button the person clicks (`tmuxy-ui/src/infra/paneUrls.ts`). |
| A flood of requests | Five URLs per ten seconds are opened or noticed; the rest are dropped. |
| Every browser on a shared session opening it | The host sends it to the client used last alone (`SessionRuntime::latest_client`, a stream filter on the web), so it opens once. |
| Something other than the script writing its marker | The marker is a `display-message` any tmux client can send. It carries nothing the script could not: the same checks apply, and the URL is hex-encoded so neither tmux's format expansion nor the message cleaning changes it. |

A URL in a notice is shown in full before anything opens, and the page opens `noopener,noreferrer`, so it gets no handle on the app.

## Pane Output Threat Model

Bytes emitted by any command running in a pane reach parsers, image decoders, and link handlers in a browser or webview context. Unlike commands entered by the user, terminal output is frequently untrusted: displaying a file (`cat untrusted.txt`), running a test suite, fetching logs, or inspecting untrusted git repositories can output arbitrary byte streams to stdout or stderr.

### The Pipeline

```
+----------------+      +-------------+      +----------------+      +-----------------+
| Program in | ---> | tmux Server | ---> | tmuxy Server | ---> | Frontend Web/ |
| Pane (stdout) |  | (%output) |  | (core stream) |  | Desktop Webview |
+----------------+      +-------------+      +----------------+      +-----------------+
  Untrusted bytes        Control mode         Deltas / SSE           Parsers, decoders,
                                                                     DOM & Canvas render
```

### Trust Boundaries

| Component | Trust Level | Rationale |
| --- | --- | --- |
| Host machine & tmux server | Trusted | Runs with the authenticated user's permissions |
| tmuxy backend server | Trusted | Local process mediating control-mode and state |
| Pane output byte streams | **Untrusted** | Any program or file can write arbitrary escape sequences or bytes |
| Browser / Webview environment | Semi-trusted | Has access to DOM, clipboard APIs, web workers, and backend API routes |

### Threat Vectors

1. **DOM Injection & Cross-Site Scripting (XSS)**
   - _Vector:_ Escape sequences or text runs attempting to inject HTML/SVG tags or execute script via DOM rendering.
   - _Policy:_ Terminal text must render as plain text nodes or canvas ink, never via unescaped `innerHTML`. Dynamic titles, tab labels, and pane annotations originating from terminal output must be escaped or treated as text content.

2. **Unsafe Hyperlinks (OSC 8 & Linkifiers)**
   - _Vector:_ Explicit OSC 8 hyperlinks (`\e]8;;<URL>\e\\`) or implicit URL regex linkifiers matching dangerous schemes (e.g. `javascript:`, `data:`, `file:`, `blob:`).
   - _Policy:_ URLs must pass an explicit allowlist of safe schemes (`http:`, `https:`, `mailto:`; `OPENABLE_URL_SCHEMES` in `tmuxy-core/src/constants.rs`). Any URL using a prohibited or unknown scheme must either be stripped or rendered as plain, unclickable text. Clicks must open in a new context with `rel="noopener noreferrer"`. The URL is also pane output as far as memory goes: one longer than `MAX_HYPERLINK_URL_BYTES` (2 KiB) opens no link, cells hold an id into one copy of it, and a screen keeps a capped number and size of them (`packages/vt100/src/hyperlinks.rs`). The cells core sends share that copy (`CellStyle::url` is an `Arc<str>`), but the wire repeats the URL on every cell under it, so a 200x50 screen of linked text is up to 20 MB of JSON in a full state.

3. **Image Decoder Exploits & Memory Exhaustion**
   - _Vector:_ Protocols supporting embedded graphics (OSC 1337 iTerm2 images, Kitty graphics protocol, Sixel) transmitting malformed base64 payloads, decompression bombs, or extreme dimensions (e.g. 65535x65535 canvas).
   - _Policy:_ Image dimensions and payload byte sizes must be strictly bounded before memory allocation or canvas creation (see [RICH-RENDERING.md](RICH-RENDERING.md)). Image decoding must occur in isolated sandboxes or off-thread decoders, and invalid image headers must fail fast without consuming excessive CPU or memory. Passed-through iTerm2 and Kitty `f=100` raster files (PNG, JPEG, GIF, WebP) have their header dimensions parsed and checked against `MAX_DECODED_IMAGE_BYTES` (at 4 bytes per pixel, with zero or unreadable dimensions refused) before being stored (`image_header.rs`). A Sixel image's canvas is bounded before it is decoded, from the raster attributes it declares and the columns and bands it draws (`sixel_plan`, which reads a `!n` repeat the way the decoder does: it widens the next sixel, whatever bytes come between), to `MAX_CANVAS_BYTES` (32 MiB, a 4K screen), as is a raw RGB/RGBA Kitty picture. That extent is then handed to the decoder as raster attributes just before its canvas first grows, so the canvas is allocated once rather than grown, and copied whole, a column or a band at a time. The decoder fills new canvas with colour 0 as it is then, so when the payload sets colour 0 again while the canvas grows, the attributes would change the picture: that payload is decoded as sent, and dropped if growing would copy more than `MAX_SIXEL_GROWTH_BYTES`. An OSC left open past `vt100::MAX_OSC_BYTES` (4 MiB) is dropped up to its terminator and never dispatched, as tmux drops one past its input buffer: vte's own OSC buffer has no cap. CHT and CBT stop at the row's tab stops. An escape split across many `%output` chunks is buffered without its earlier chunks being scanned again, and a run of unterminated escapes in one chunk is scanned once, so neither turns into quadratic work. Those canvases are decoded and encoded on the pane's monitor, so each pane has a decode budget over time (`control_mode/images/decode_budget.rs`): a token bucket of decoded bytes, four canvases of burst earned back at one canvas a second, from which a Sixel canvas, a raw Kitty picture and a ZLIB inflate are paid; a picture it cannot pay for is dropped like an oversized one, and the time is the caller's (`ImageParser::process_with`). A compressed `f=100` file inflates to no more than an uncompressed one can be (`MAX_CHUNKED_IMAGE`), and a pane keeps at most `MAX_PANE_IMAGE_BYTES` of pictures in its own store as in the host's, the oldest going first. A chunked Kitty transfer is bounded three ways (`control_mode/images.rs`): how many may be open at once, how large one may grow, and how long one may stay open without finishing — a transfer that stops sending is dropped after `MAX_CHUNKED_AGE` instead of living as long as the pane.

4. **Clipboard Poisoning (OSC 52)**
   - _Vector:_ A program writing malicious shell commands to the system clipboard via OSC 52, tricking the user into pasting and executing dangerous commands.
   - _Policy:_ OSC 52 clipboard writes obey bounds rather than a prompt — a confirmation on every yank would break the legitimate use (nvim or tmux yanking over ssh, which is the reason the sequence is honoured at all) and train the user to click through it. The bounds: vt100 forwards the sequence only when every payload byte is base64 (`A-Za-z0-9+/=`, `packages/vt100/src/perform.rs`); core refuses raw base64 over `MAX_CLIPBOARD_BASE64_BYTES` (2 MiB) and a payload that does not decode to UTF-8 (`control_mode/osc.rs`); only the **active pane** may write, so a tailed log or a stray ssh session cannot replace what the user is about to paste; the decoded payload is capped (`MAX_CLIPBOARD_BYTES`, applied by the aggregator to a mirrored paste buffer too, so the in-browser engine gets it as well as the server and the desktop); one write per pane per `MIN_CLIPBOARD_INTERVAL` (the first, even when one output holds several), so a program writing in a loop cannot keep the clipboard from the user; and every accepted write announces itself on the status line, naming the pane and the size, so a clipboard the user did not set is never silent. tmux paste buffers, which are global to the tmux server, are mirrored only when a pane of _this_ session is in copy mode — and tmux's own OSC 52 handling is turned off on the session (`set-clipboard off`, enforced with the other settings in `control_mode/monitor_core/attach.rs`), so a pane's write cannot reach the buffer mirror and arrive past the active-pane gate that way. A plain `tmux attach` to the tmuxy socket therefore does not get OSC 52 to its own terminal; tmuxy's clients do, through tmuxy.

5. **ReDoS & Parser Desynchronization**
   - _Vector:_ Pathological escape sequences designed to trigger exponential regex backtracking in parsers or desynchronize the terminal state machine.
   - _Policy:_ All sequence parsers and URL detectors must guarantee linear-time parsing. Malformed or truncated sequences must be discarded cleanly without locking the main rendering thread.

6. **Control-Mode Framing Spoofs**
   - _Vector:_ A pane prints lines shaped like tmux's own block guards (`%end …`, `%begin …`), its notifications (`%exit`, `%window-close @1`), or tmuxy's marker lines, and a `capture-pane` — the initial sync, a resize, copy mode, a client's query — carries them to the aggregator inside a response block, where read as framing they would close a block early or end the connection.
   - _Policy:_ A block's body is everything up to the `%end`/`%error` that repeats its `%begin`'s guard (`control_mode/parser/block.rs`). Every marker line carries a 128-bit token the aggregator draws from the OS random source when it is made (`Markers`, via `random.rs`; per page load in wasm); it travels only on the control-mode connection and never into a pane's output. tmux does keep the commands a client ran, the token in them, in its message log (`show-messages`), readable only through the tmux socket, and a program with the socket can already run any tmux command, so imitating a marker gains it nothing; the token is a secret from what a pane prints, not from a local process. The block after a read's BEGIN marker (a capture, a list, a buffer or client read) is that read's output by position, whatever it says. A13 in [INVARIANTS.md](INVARIANTS.md). The in-browser guest's own tracker (`infra/transport/drivers/guest/controlMode.ts`) keeps fixed marker words: its tmux runs in a VM inside the user's own tab.

7. **Forged Pane Status (OSC 7501)**: see [RICH-RENDERING.md](RICH-RENDERING.md#program-status-osc-7501).

8. **Replies Typed Into a Pane (`CSI 16 t`, `CSI 14 t`)**
   - _Vector:_ Pane output that asks the terminal for its cell size gets an answer typed into the pane as input (`send-keys -H`). A `cat` of a file full of queries, or a program asking in a loop, could fill the pane's input, and a reply that carried bytes from the output would be input a program chose for another.
   - _Policy:_ Only the bare `CSI 16 t` and `CSI 14 t` are answered, only into the pane that asked, and only on a tmux that does not answer them itself (before 3.4). The reply holds `ESC [`, a fixed lead digit, the numbers and `;` and `t`: the numbers come from `@tmuxy-cell-px` (read as two numbers up to 1000 with two decimals, anything else is no size) and the pane's size, never from the output. A pane gets at most four replies a second (`cell_size::MAX_REPLIES`); the rest are dropped, not queued. With no size announced, nothing is answered. See [MOUSE.md](MOUSE.md#the-cell-size).

### What Fuzz Tests Must Guarantee

Automated fuzzing over terminal parsers and sequence handlers must verify:

- **No Panics or Unhandled Exceptions:** `tmuxy-core` and frontend stream consumers never panic, throw, or crash on random or adversarial byte streams.
- **Strict Scheme Filtering:** Fuzzing URI inputs against OSC 8 and linkifiers never emits an `<a>` tag with `javascript:`, `vbscript:`, or unvetted schemes.
- **Bounded Resource Consumption:** Arbitrarily large or invalid base64 image chunks terminate within bounded memory and time budgets.
- **Parser Resynchronization:** An incomplete, nested, or corrupt escape sequence never corrupts subsequent output lines or state updates.
