# tmux Versions, Bugs and Workarounds

Version-specific tmux behaviour tmuxy depends on or works around. Part of [TMUX.md](TMUX.md).

## tmux Version

Tmuxy targets **tmux 3.7a** (devcontainer, CI, and the in-browser v86 guest all build it from source). Several workarounds below were discovered on 3.3a/3.5a and are kept because they remain safe on 3.7a.

The minimum is **tmux 3.2** (**3.3+** recommended). The desktop app and `tmuxy server` run `tmux -V` at startup and refuse an older or missing tmux with a message saying how to install or update it — a dialog on the desktop, stderr for the server (`tmuxy-core/src/tmux_check.rs`). On tmux older than 3.3, tmuxy still starts and attaches, logging a warning once at startup or attach about the `remain-on-exit` crash below (and printing it on stderr for `tmuxy server`). A build that reports no version number (`tmux master`) is accepted. The Homebrew cask and the `.deb`/`.rpm` packages declare tmux as a dependency.

3.2 is the floor because control-mode flow control (`pause-after`) and format subscriptions (`refresh-client -B`) arrived in it, and because it is what Ubuntu 22.04 LTS ships — the oldest system the AppImage catalog tests on. The nightly matrix runs 3.2a alongside 3.4, 3.5a, 3.7a and 3.8 (what Homebrew ships), the full E2E suite on each, so the floor and the newest release are both versions something exercises. Every push also runs the snapshot, alternate-screen and extended-keys suites on 3.4 — the tmux Ubuntu ships, and the version two product bugs were specific to — as the `tmux-3.4` entry of the E2E matrix (`tests/e2e-suites.json`).

What differs between the supported versions, and how tmuxy copes (the commands tmux does not announce, which the monitor re-lists behind, are one table: `tmuxy-core/src/tmux_compat.rs`):

| tmux | Difference | tmuxy |
| --- | --- | --- |
| 3.4 and earlier | Extended keys differ: no `extended-keys-format` (CSI u is the only form), a program that asks gets them even with `extended-keys off`, Ctrl+I and Ctrl+M stay Tab and Enter, and for a program that asked nothing Shift+Enter types the text `S-Enter` and Ctrl+Enter sends nothing | The defaults set the format with `set -sq`. The rest is **tmux's own**: [TMUX-KEYS.md](TMUX-KEYS.md) |
| 3.2 | No `allow-passthrough` option (passthrough is always on) | The monitor sets it with `set -q`, which an older tmux skips silently |
| 3.2 | No `%message` notification in control mode (`display-message` without `-p` arrived in 3.4) | Client commands that tell the person something inside a command list use `display-message -p`, whose line arrives inside the command's reply block and is shown by `ReportFailure` (`tmuxy-core/src/control_mode/monitor_core/replies.rs`) on every supported version. A process outside the monitor writes `@tmuxy-notice` too (`tmuxy-core/src/notice.rs`) |
| 3.2 | No `%layout-change` after `swap-pane` | The monitor re-lists the panes behind every swap a client sends, unless the server said it is 3.3 or later (`TmuxCaps::announces_pane_swaps`); one a script makes (a pane-group switch) shows only as a `%window-pane-changed` naming a pane the window does not list, which re-lists them on any version (A19) |
| 3.2 | A pane kept open by `remain-on-exit` that exits while its last output is still queued for a control-mode client crashes the server (`control_write_pending` reads the pane's closed buffer). Fixed in 3.3 by upstream commit `5fdea440ce`, which Ubuntu 22.04's and RHEL 9's 3.2a do not carry | **Known limitation.** Pane groups and `tmuxy pane wait` set `remain-on-exit`, so an `exit` there can take the server down on 3.2; nothing tmuxy sends avoids it. tmuxy warns once at startup or attach; the fix is tmux 3.3 or later. The E2E test of an `exit` in a group is not run on 3.2 (`tests/7-regression-bugs-b.test.js`) |
| 3.2 | Emoji sequences get different widths: a ZWJ sequence (`👩‍💻`) and an emoji with a skin tone (`👍🏽`) take 4 columns instead of 2, a text symbol with VS16 (`❤️`) takes 1 instead of 2 | **Known limitation.** tmuxy's emulator follows the 3.4+ rules, so on a line holding such a sequence everything after it renders a column or two off tmux's own grid. CJK, single emoji, flags and combining marks agree. See [RICH-RENDERING.md](RICH-RENDERING-CELL-GRID.md#cell-widths-must-agree-with-tmux) |
| 3.6 | An emoji followed by its skin-tone modifier (`👍🏽`) takes 4 columns: the modifier stays its own 2-column character (measured on 3.6a; the modifier before the emoji, ZWJ sequences, flags and VS16 combine as on 3.4 and 3.7) | **Known limitation**, as for 3.2: tmuxy's emulator follows 3.4 and 3.7, so on such a line everything after the sequence renders two columns off tmux's grid |
| 3.4 | `run-shell` output — and a "returned 1" for a command that failed — is shown in `view-mode` on the target pane rather than handed to the calling client; every key typed afterwards goes to the mode, not the shell | The CLI runs every command it sends through `run-shell` with its output and exit status redirected to files, and prints them itself (`_run_shell` in `packages/tmuxy-cli/bin/tmuxy/_lib`), so `run-shell` has nothing to show. A session restore, which reads what its pane-group park step prints, has it write the answer into a `@tmuxy-restore-answer-<session>` server option instead (`ask_run_shell` in `tmuxy-core/src/session_snapshot/restore.rs`). A `run-shell` the UI sends without waiting for its output (a binding, a pane-group or navigation script, the command prompt) runs inside a wrapper that keeps the output and exit status in a per-command `@tmuxy-run-<id>` option, which the same command list reads back; the client shows the output as a notice and a failure as an error (`tmuxy-core/src/control_mode/monitor_core/run_shell.rs`). That relay runs on every version, so later ones show the output too |
| 3.8 | `#{window_layout}` is JSON (`{"V":2,"L":{…}}`) rather than `csum,WxH,X,Y[…]`, and no earlier tmux's `select-layout` takes it back; `%layout-change` still carries the classic string | Session snapshots store the classic string: `tmuxy-core/src/layout.rs` (`parse_json`) reads the JSON into the same tree the classic parser builds, and serialises it with tmux's checksum. A snapshot saved on 3.8 restores on any supported version |
| 3.8 | `prefix g` is bound by default, to `switch-client -T move` (move a floating pane). The client answers `prefix g` (Go to, the palette on places) only while the prefix table has nothing on it, so the binding took the key and the palette never opened | `tmuxy.defaults.conf` unbinds `g`, as it does `s`, `S` and `T`; a `g` the user binds in a later file of the chain still wins. Held by `tests/conf_templates.rs` (`the_client_keys_that_yield_are_unbound_after_the_defaults`, every client key that yields, on every tmux the nightly matrix runs) and the nightly's E2E run of `tests/2-layout-navigation-palette.test.js` on 3.8 |
| 3.7 and earlier | A notification raised while a command runs can arrive inside that command's `%begin`/`%end` block. 3.8 queues it until the block has closed (tmux issue 5458) | Inside a block every line is the reply's body, since a capture's own text can read `%output …` or `%end …` too: such a notification is part of the reply, and the pane's next output or capture brings it up to date. Pinned by `control_mode/parser/tests.rs` (`a_notification_queued_before_or_after_a_reply_is_read_as_one`, `before_tmux_3_8_a_notification_inside_a_reply_is_its_body`) |
| 3.8 | A command line's `%layout-change`s come one per command, each with the layout as that command left it; 3.7 and earlier send them once the line is done, all with the final layout. A drop in a layout (`tmuxy-layout-drop`) is one line of swaps and a `select-layout`, so 3.8 first reports the panes swapped in the old rows. Folding that sent a `select-layout` of the old rows that landed after the verb's own, and the panes ended in the wrong rows | The aggregator holds a window a verb reshapes (`tmuxy-core/src/control_mode/state/arrange_ops.rs`, `landed`) until the verb's reply marker: no fold (`collapsible_layout_commands`) and no `resizew` (`tmuxy-core/src/control_mode/monitor_core/sizing.rs`) for it until then, then a fold if tmux left it out of shape. Pinned by `tmuxy-core/src/control_mode/monitor_core/tests_stack.rs` (`a_move_reported_command_by_command_is_not_folded_back_into_its_old_rows`) and the nightly's run of `tests/2-layout-navigation-stack.test.js` on 3.8 |
| 3.7 and earlier | A command template puts `%%` in unescaped, so `'%%'` in a `choose-window` or `command-prompt` template ends its quote at a `'` in a session name, and the rest runs as tmux commands, `run-shell` included: a crafted session name runs a shell command when one of its windows is picked. 3.8 escapes `%%` for single quotes | Every shipped template takes its input as `"%%%"`, which tmux escapes on every supported version (`tmuxy.defaults.conf`). `tests/conf_templates.rs` checks no shipped config quotes `%%` in single quotes, and drives `choose-window` on a real tmux in a session named `it's` and in one crafted to run `run-shell` (it does with `'%%'` before 3.8, never with `"%%%"`) |
| 3.8 and earlier | A server whose own working directory has become unreadable, such as the FUSE mount of an AppImage that has since exited, skips the change of directory for every new pane: `getcwd` fails, so tmux never calls `chdir`. Each new shell starts in the dead directory, whatever `-c` or the session's start directory say, and bash prints `getcwd: cannot access parent directories`. tmux's master branch falls back to `/` | No command reaches a running server's own directory, so tmuxy never starts one there: `spawn_tmux` (`tmuxy-core/src/control_mode/connection/spawn.rs`) starts tmux outside the AppImage's mount (`appimage_env::working_dir_outside_appdir`). A server an older build started inside the mount has to be restarted |

## Version Capabilities

Most differences above are handled without knowing the version: a `-q`, a re-list, a layout read by its shape. Where knowing it lets tmuxy skip work or use something newer, it asks. When the monitor attaches, it prints `#{version}` behind a marker of its own (`Markers::version_read_command` in `tmuxy-core/src/control_mode/state/markers.rs`). The answer becomes the aggregator's `TmuxCaps` (`tmuxy-core/src/tmux_compat/caps.rs`). Since the server expands it, a server reached over SSH is judged by its own tmux, not by the one on this machine.

Until the answer comes, every workaround stays on: an unknown version counts as the oldest supported one. A build of tmux's development branch (`master`) counts as the newest; a distribution's own tag (`openbsd-7.4`) says nothing of the tmux behind it and counts as unknown. `next-3.8` and `3.8-rc` read as 3.8.

| Capability | From | What it changes |
| --- | --- | --- |
| `announces_pane_swaps` | 3.3 | No pane re-list behind a `swap-pane`: the `%layout-change` brings it (tmux queues it, so it can come after the next reply) |
| `answers_pixel_size_queries` | 3.4 | tmux answers `CSI 14 t` and `CSI 16 t` itself, from its default 16 by 32 a cell (a control-mode client cannot give it a size), so tmuxy does not answer them from `@tmuxy-cell-px`; before 3.4 nothing answers and tmuxy does ([MOUSE.md](MOUSE.md#the-cell-size)). An unknown version is taken to answer: two answers are worse than none |
| `sends_messages` | 3.4 | No `@tmuxy-notice` beside a `display-message` |

`tests/tmux_caps.rs` checks each row against the tmux it runs on, so the nightly matrix checks it on every supported version.

Five E2E test bodies return early on older tmux versions: `tests/7-regression-bugs-b.test.js` (<3.3, `remain-on-exit` crash above), `tests/3-rendering-protocols-links.test.js` (<3.4, capture omits OSC 8 links), `tests/3-rendering-protocols-browser.test.js` (2 tests, <3.4 checks the refusal fallback), and `tests/1-input-interaction-prompts.test.js` (<3.4, no OSC 133 marks). `bin/ci/version-skips.mjs` ratchets that count (`versionEarlyReturns` in `bin/ci/ratchets.json`) so no new silent version skip lands uncounted.

## `new-window` Crashes Control Mode

**Bug:** Sending `new-window` (or `neww`) through control mode stdin crashes the tmux server in tmux 3.5a. This also happens when `new-window` is called from a `run-shell` command while a control mode client is attached.

**Workaround:** Use `split-window` + `break-pane` as a compound command:

```
splitw -f ; breakp
```

This splits the current window and breaks the new pane into its own window: `new-window` without the crash. Untargeted, it runs in the sender's live session (X14). The split is of the whole window (`-f`): a split of the current pane fails with "no space for new pane" when that pane is too small, and no tab was made.

**Where it's applied:** `route_command` (`packages/tmuxy-core/src/command_router.rs`) finds a `neww`/`new-window` in any client command — inside a pinned compound or a `{ … }` block too — and swaps it for the rewrite, via `CommandList::rewrite_new_window` in `tmux_command.rs` (the one tmux command-list grammar). `NewTab` (`packages/tmuxy-core/src/tmux_command/new_tab.rs`) is the single place the `splitw -f ; breakp` list (with its optional resize) is spelled, for the rewrite, `tmuxy tab create` and the MCP's `tab_create` alike. Both transports reach it through `tmuxy_core::host::handle` — the web server's `/commands` route and the desktop's `dispatch` command (`packages/tmuxy-tauri-app/src/commands.rs`) — so no client path to tmux bypasses it. The E2E suite's sessions are created by the server itself (`tests/helpers/TmuxTestSession.js`), through the `-CC new-session` that opens the connection.

## Tauri Desktop App: `new-window` Handling

The native desktop menus (the macOS menu bar and the native popups) are built by the frontend from its menu spec (`packages/tmuxy-ui/src/components/menus/specs/`, rendered natively by `infra/menus/nativeMenu.ts`), so every item's callback runs in the page and dispatches through `useMenuDispatch` (`components/menus/SpecMenu.tsx`) — the same control-mode-safe path as the in-app menu, rewrite and `@tmuxy-window-type` tag included. The Rust side holds no menu of its own.

## `%unlinked-window-close` Events

**Behavior:** tmux fires `%unlinked-window-close` (instead of `%window-close`) for windows that are not the current one, in **any session** sharing the same tmux server. The parser handles both event types (`parser.rs`). The aggregator (`control_mode/state/events.rs`) removes the window only when it already knows it — a window it listed is one of this session's — and ignores one it never saw, which belongs to another session.

## `pane_in_mode` Is Not "In Copy Mode"

`#{pane_in_mode}` is 1 for **every** mode tmux has for a pane — copy-mode, but also
view-mode, tree-mode, buffer-mode and client-mode. The client turns that flag into its own
copy mode, which renders the scrollback and **hides the live terminal**, so a pane in any
other mode disappeared behind a scrollback view that nothing would close.

The pane row therefore asks which mode the pane is in — copy mode, view mode, or
anything else — as one int (`PANE_MODE_FLAG` in `tmuxy-core/src/constants/tmux_formats.rs`).
It expands to the same single int-like field, so the row parser's positions and its
`@window` anchor are unchanged. `%pane-mode-changed` only asks for the pane's row again;
the row is the one source of the mode (see `control_mode/state/events.rs`).

View mode is where `run-shell` output lands on tmux 3.4 (the version table), and `prefix s` opens tree mode on any version; either would hide the live terminal behind a scrollback view nothing closes if the row reported only `pane_in_mode`. A lockstep test in `constants/tests.rs` keeps the format from regressing to the broader field.

### View mode is closed, with a notice

View mode still reaches a tmuxy pane on every version: a `run-shell -b` that prints opens
one on the current pane (`cmd_run_shell_print` with no command item — the relay in
`control_mode/monitor_core/run_shell.rs` leaves `-b` alone, since nobody waits for it), a plugin or tmux.conf
binding doing the same, or a terminal client attached to a grouped session. tmuxy draws
no view mode, and `capture-pane` reads the pane's own grid, never a mode's text, so the
pager cannot be shown either. Left open, every key goes to it, and `:` opens a prompt on
the control client that stalls tmux.

When a pane row first reports view mode, the aggregator asks `list-clients` who is
attached (a marker-wrapped in-band read, like the yank mirror's `show-buffer`). With only
control clients on the session and its group, it resets the pane's modes with
`copy-mode -q` — which needs no client terminal and is safe through control mode on every
version — and shows a notice saying the view was closed. A terminal client of the session
(or of one grouped with it) sees the pager and can close it, so its listing is kept.

Prompt commands that print (`show-messages`, `list-keys`) never open a view for a control
client: tmux answers them inside the command's reply. The monitor shows that reply as a
notice (`control_mode/monitor_core/replies.rs`, the `ReportFailure` waiter), clipped like a `run-shell`'s
output, instead of dropping it. `prefix ?` is a client key and never reaches tmux; the
help modal is native.

## `confirm-before` Waits for a Key the Control Client Never Gets

`confirm-before` without `-b` holds the command queue of the client that ran it until
its y/n prompt is answered. Run on the control client, the prompt opens where no key
reaches, so every later command of the app waits behind it and times out: tmux's own
`prefix x` and `prefix &` froze the app. With `-b` nothing waits, but the prompt still
cannot be answered. So the client never sends one: it asks in its own close question,
or for any other command in its command prompt (`askBefore` in
`tmuxy-ui/src/machines/app/dispatch.ts`, Q8 in INVARIANTS-CLIENT-MODEL.md).
Anything else that holds that queue no longer freezes the app for good: a link
that has sent nothing for 20 s when a reply times out is ended and a fresh client
attached (X16 in INVARIANTS-CONNECTION.md, `tests/silent_link.rs` in tmuxy-core).

## A Client With `$TMUX` Is "Nested" When Its Pty Reuses a Dead Pane's

tmux refuses a client that has `TMUX` set and whose tty is one a pane records, dead panes included: a pane kept by `remain-on-exit` still records the pty it gave back, and the next pty opened gets that number. A tmuxy started from a pane (a supervisor restarted there) then could not attach at all. The control-mode client drops `TMUX` and `TMUX_PANE` (`control_mode/connection/spawn.rs`); `packages/tmuxy-core/tests/control_mode_nested.rs` holds it.

## Flow Control

tmux 3.2+ supports `pause-after` flow control. The monitor configures `pause-after=5` (pause if a client falls 5 seconds behind). When a pane is paused, the monitor responds with `refresh-client -A '%pane:continue'` to resume. This prevents unbounded memory growth during heavy output. tmux drops the output it held for a paused client and restarts the stream from the pane's current output, so the resume is one command list that captures the pane right after the `continue` (invariant M16). tmux writes its `%continue` inside that command's reply block, not as a notification. On 3.6 it was seen to pause only when something else keeps the pane flowing, such as a terminal client on the same session; with control clients alone it stopped reading the pane instead.

## tmux 3.7a Format Expansion

Where tmux expands `#{...}` in a command string, and the rules that hold on every supported version: [TMUX-COMMAND-STRINGS.md](TMUX-COMMAND-STRINGS.md#tmux-37a-format-expansion-critical).
