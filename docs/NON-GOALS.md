# Non-Goals

This document describes what tmuxy intentionally does NOT do. These are conscious decisions, not missing features.

## Target Audience

Tmuxy is for people whose work **runs in tmux** — long-lived sessions, agents left working, a laptop picked up from a phone — whether they know tmux's keys yet or not. The README's "beginner-friendly" means a newcomer can drive it with the mouse, the menus and the key hints and learn the keys as they go; it does not mean tmuxy courts people who do not want tmux at all, and it is not a replacement for a standalone terminal emulator.

## Core Philosophy

**Tmuxy is a tmux UI, not a terminal emulator.**

We delegate terminal emulation to tmux. We render what tmux gives us. We don't re-implement what tmux already handles well.

---

## Non-Goals

### 1. Full Terminal Emulation

We do NOT maintain a local terminal state machine (cursor position, SGR attributes, scroll regions). Tmux already does this.

### 2. Live Local Scrollback Buffer

We do NOT continuously buffer a pane's output on the client. tmux is the only owner of scrollback history.

What we _do_ render client-side is a **view** of it: the mouse wheel in a normal shell opens the client-only scroll view, which renders scrollback **fetched on demand from tmux** (`get_scrollback_cells` → `capture-pane`), lazily in chunks as the user scrolls, and discards it when the view closes; tmux itself is never put into copy mode by the wheel — see [COPY-MODE.md](COPY-MODE.md). In alternate screen (vim, less), the wheel sends arrow keys. So scrolling works and scrollback renders client-side, but the history always comes from tmux at scroll time, never from a buffer we keep in sync with live output.

**Why no live buffer?**

- Duplicates tmux's work
- Unbounded memory growth on the client
- State divergence risk against the pane tmux actually holds
- Lost on page refresh anyway

### 3. Local Search (Cmd+F / Ctrl+F)

We do NOT implement browser-style find-in-page for terminal content. Users search via tmux copy mode (`Prefix + [` then `/` or `?`).

**Why?** A find-in-page would have to search history we don't hold — the copy-mode `lines` map covers only the chunks fetched around the current viewport, so a client-side search would silently miss matches outside it. Searching in tmux searches the real buffer.

### 4. Local Echo / Input Prediction

We do NOT predict keystrokes locally to reduce perceived latency (like mosh does). Every keystroke round-trips through tmux.

**Why?**

- Only benefits high-latency connections
- Tmuxy is primarily for local/LAN use
- Adds significant complexity
- Risk of prediction errors

### 5. Binary Protocol

We use JSON over SSE/HTTP, not a binary encoding (MessagePack, Protobuf). The web server does compress what it answers in transit, with gzip or brotli when the browser takes it (`tmuxy-server/src/server/delivery.rs`): the bundle, a full state, a pane's scrollback. The event stream is left as it is, since a compressor would hold a frame back.

**Why?**

- For local tmux, bandwidth is not the bottleneck
- JSON is debuggable and simple, and stays so under `Content-Encoding`
- Premature optimization

### 6. Unicode Width Calculation

We do NOT maintain our own `wcwidth` tables for character width calculation. Tmux renders the grid; we display it.

Text selection does not need one either: copy mode selects cells of the grid tmux laid out, one cell per column, where a wide glyph's second column is a cell of its own holding no text, so a copy skips it. A selection's columns are therefore tmux's columns, with no width worked out on our side. See [COPY-MODE.md](COPY-MODE.md).

### 7. Canvas/WebGL Rendering

We use DOM rendering (spans), not canvas or WebGL.

**Why?**

- DOM is simpler and works
- Native text selection works with DOM
- Chrome controls (tabs, menus, palette, status bar) use standard DOM and ARIA; the live terminal grid itself stays `aria-hidden="true"` with `aria-live="off"` so continuous TUI output does not flood screen readers
- Canvas/WebGL is premature optimization

### 8. Resuming Processes Across a Restart

A session snapshot (`tmuxy_core::session_snapshot`) records a session's SHAPE —
tabs, splits, floats, sidebars, groups, each pane's directory and the program
it ran — and rebuilds that. It does not and cannot resume the processes: no
portable mechanism checkpoints a live process with its ptys and sockets, and
the one that tries (CRIU) is Linux-only and privileged. A restored pane offers
its program at the prompt; a program that wants to come back to where it was
says how through `tmuxy pane restore-cmd` (`claude --resume <id>`, `nvim -S`).
Shell variables, half-typed input and remote connections are gone with the
process, as they are in tmux-resurrect and Zellij. A pane group comes back whole —
its members parked out of view return parked, in pane-id order — but the
position of the visible member among them is not kept: it comes back first.

### 9. Simultaneous Multi-Session Views

We do NOT render more than one tmux session at a time. One tmuxy instance is attached to one session; there is no split view across sessions and no cross-session pane layout.

Switching between them _is_ supported — the session switcher (a dropdown that filters as you type, `SessionMenu.tsx`) and `tmuxy session switch` reattach without a page reload. The switcher also attaches to a different tmux socket, locally or over SSH, by retargeting the running monitor rather than relaunching.

### 10. SSH via Web Server

SSH connections (remote server attachment) are only available in the Tauri desktop app. The web server accesses the host's local tmux; there is no browser-to-SSH tunnel.

---

## What We DO

- Render tmux panes accurately
- Handle keyboard input and forward to tmux
- Support tmux window/pane operations (split, resize, close, navigate)
- Provide a clean, modern UI for tmux
- Parse OSC sequences for hyperlinks and clipboard (targeted, not full emulation)
- Decode terminal image protocols (iTerm2 OSC 1337, Kitty Graphics, Sixel) and render them as inline `<img>` placements — see [RICH-RENDERING.md](RICH-RENDERING.md)
- Auto-reconnect on connection drop
- Handle flow control for stability

---

## Revisiting Non-Goals

These decisions can be revisited if:

1. Target audience changes (e.g., targeting non-tmux users)
2. A feature becomes trivial due to other work (e.g., local scrollback after OSC parsing)
3. Strong user demand with clear use cases

Until then, we stay focused on being the best tmux UI, not another terminal emulator.

## Related

- [COPY-MODE.md](COPY-MODE.md) — Client-side scrollback rendering (the one scrollback-like feature we implement; history fetched from tmux on demand)
- [RICH-RENDERING.md](RICH-RENDERING.md) — Image protocol support (iTerm2, Kitty, Sixel) and OSC 8 hyperlinks
