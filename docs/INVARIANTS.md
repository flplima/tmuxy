# Invariants

Cross-layer promises, each with the test that holds it. Doc comments explain _how_ an invariant is kept; this file indexes _what_ is promised across a seam and _whether anything checks it_. Module-local assertions stay in code.

| Column | Meaning |
| --- | --- |
| `Id` | Stable name prefixed by seam. Cite in commits and test titles; never renumber. |
| `Kind` | `ordering` (A before B), `safety` (X never happens), `liveness` (Y happens within a bound). Ordering/liveness want a property or interleaving test, not one scripted run. |
| `Stated in` | Code defining the mechanism. |
| `Enforced by` | `file › test title`. `(example)` marks a single scripted run standing in for a property; `—` means uncovered. The policy step (`bin/ci/invariant-enforcers.mjs`) reads every `file › title` in the cell: a tracked file whose path ends in `file` must declare a test titled `title` (an `it`, `test` or `describe` title, a story's name, a `#[test]` function); `…` stands for any text and a tier tag may be left out; a `› title` with no file reuses the file named before it. The cells holding a `—` are counted, and the count may only go down. |

| Prefix | Seam |
| --- | --- |
| `A` | Control-mode events → `StateAggregator` → `SideEffect`s (`tmuxy-core`, sans-IO) |
| `M` | `SideEffect`s → `MonitorCore` → each host's dispatch → tmux commands (`tmuxy-core`, the native monitor and the wasm guest) |
| `X` | Tmux connection and command router (`tmuxy-core`) |
| `S` | Server → client stream: SSE seq, ring buffer, first state (`tmuxy-server`) |
| `C` | Client stream stage: sequencer, resync, per-frame coalescing (`tmuxy-ui`) |
| `Q` | Client command queue and keyboard batching (`tmuxy-ui`) |
| `P` | Client model: predictions and reconcile (`TmuxClientModel`) |
| `U` | UI-mode records: copy mode, resize preview, scrollback, menus |
| `L` | Session lifecycle: attach, restore, autosave |
| `H` | Agent hooks → pane state: `tmuxy agent hook`'s background job (`tmuxy-cli`) |
| `W` | Widgets: a page's data file and kept view → the page's frame (`tmuxy-ui`) |

See `AGENTS.md`: a bug-fix commit on a seam cites or adds a row, and a row's enforcer is a test title that exists (the lint gate's policy step checks each one: `bin/ci/invariant-enforcers.mjs`).

## A — aggregator effects

| Id | Invariant | Kind | Stated in | Enforced by |
| --- | --- | --- | --- | --- |
| A1 | Step effect order: `Send(WindowSetup)` → `Notify` (images, clipboard, messages) → `Send(Own)`/`Reply` → `Send(WindowRelist)` → `Send(PaneRefresh)` → `Send(Resume)` (a resume and the capture it carries, M16) → `Emit`. | ordering | `control_mode/state/step_and_output.rs` (`step_at`) | `state_aggregator_props.rs › effects_within_a_step…`, `› the_seam_events_reach…` (property) |
| A2 | Window add/close relists before emit: `Send(WindowRelist)` precedes `Emit`. | ordering | `control_mode/state/step_and_output.rs` (`step_at`) | `state_aggregator_props.rs › window_add_refresh_precedes_any_emit` (property); A1 |
| A3 | Tag-only steps promote to `Window` change so untagged windows emit immediately. | liveness | `control_mode/state/step_and_output.rs` (`step_at`) | — |
| A4 | Every read the aggregator issues — captures, `list-panes`, `list-windows`, the stash list, buffer and client reads — routes by its marker, never arrival order or shape; an unmarked block changes nothing; dead-pane captures are discarded. | safety | `control_mode/state/markers.rs` (`Read`), `control_mode/state/command_response.rs` | `state/tests_capture.rs › capture_routing…`, `› capture_marker…`, `› capture_for_dead_pane…`, `› a_failed_capture…`, `control_mode/state/tests.rs › an_unmarked_ack_changes_nothing`, `› non_list_panes_output…`; `state_aggregator_props.rs › queue_captures…` (property) |
| A5 | Output between reply markers skips pane/window parsers; mismatched END fails the older reply cleanly. | safety | `state.rs` (replies) | `control_mode/state/tests.rs › a_query_between_markers…`, `› a_mismatched_end_marker…`, `› non_list_panes_output…` |
| A6 | Reply-wrapped commands send `BEGIN`, cmd, `END` in order, each its own line; `END` runs even after `%error`. | ordering | `control_mode/state/markers.rs` (`reply_wrapped_lines`) | `control_mode/state/tests.rs › reply_markers_collect…`, `› a_failed_block_fails…`; `reply_channel.rs › replies_come_back…` (real tmux); `AppOptimistic.stories.tsx › RefusedSplitReportsTmuxsReason` (v86) |
| A7 | Settling emits at most one `EmitState` and clears by safety ceiling (silently if idle). | liveness | `state.rs` (`arm_settling`, `tick`) | `state_aggregator_props.rs › settling_window…`, `› settling_round_trips`, `› suppressed_window…` (properties); `state_aggregator_sideeffects.rs › tick_after_deadline…`, `› tick_safety_timeout…` |
| A8 | `change_type` surfaces during suppressed emissions so settling timers extend on window changes. | liveness | `state.rs` (`step_at`) | `state_aggregator_sideeffects.rs › change_type_is_surfaced…`, `› step_at_extends…`; `state_aggregator_props.rs › emit_state_change…` (property) |
| A9 | A pane whose screen is unknown — moved to another window, or just appeared (a split, a group member back from the stash) — holds `%output` until its capture lands or fails: no state carries a screen built from a fragment. A group member back from the stash shows the screen it left with until then, never a blank grid, and so does its stub while parked, which a tab click's prediction draws before tmux answers. | safety | `state.rs` (`panes_awaiting_capture`, `parked_panes`) | `tests_awaiting_capture.rs › a_moved_pane…`, `› a_pane_that_appears_shows_no_screen_before_its_capture`, `› a_member_swapped_back_in_shows_its_last_screen_before_its_capture`; `2-layout-navigation-groups.test.js › a tab click and ctrl+l draw the member switched in with its text from its first frame and the slot never bare, zoomed or not` |
| A10 | Stray `%end`/`%error` without `%begin` never produces a command response. | safety | `parser.rs` | `parser/tests.rs › stray_end_without_begin_is_ignored`; `pane_bytes_props.rs › …arbitrary_lines`, `› …hostile_notifications` (properties) |
| A11 | A pane's output bytes reach the emulator exactly, wherever tmux cut its `%output` lines — a character split across lines included, and a picture's escape taken out on the way ends the sequence it cut short, as on a terminal — so the screen is the same however it was cut; pane output is never read as text. | safety | `parser.rs` (`parse_line`), `control_mode/connection/read_line.rs`, `control_mode/images.rs` (`process_with`) | `pane_bytes_props.rs › output_cut_anywhere_carries_the_bytes`, `fuzz_parsers.rs › the_same_output_split_differently_leaves_the_same_screen`, `› output_one_byte_per_line_leaves_the_same_pane`, `connection/read_line.rs › the_events_are_the_same_however_the_pty_reads_were_cut`, `images/tests_split.rs › image_parsing_is_the_same_wherever_the_output_is_cut` (properties); against real tmux (`tests/corpus`, `bin/record-tmux-corpus`): `tmux_corpus.rs › the_pane_output_comes_out_as_the_program_wrote_it`, `› the_pane_shows_what_tmux_shows`, `read_line.rs › each_recorded_transcript_reads_the_same_at_any_read_size`; `control_mode_push_api.rs › a_character_split_across_output_lines_reaches_the_screen_whole`; `images/tests_split.rs › a_stripped_escape_ends_the_sequence_it_cut_short`, `› a_dcs_ends_at_a_c1_st…` |
| A12 | An in-browser guest runs the native client core (`MonitorCore`, compiled to wasm): its replies are the core's (what came between the reply's markers, a relayed `run-shell`'s output, tmux's refusal, a timeout), and its attach, routing and timers are the native ones. | safety | `tmuxy-wasm/src/lib.rs`; `infra/transport/drivers/guest/GuestEngine.ts` | `tmuxy-wasm/src/lib.rs › replies_refusals_messages_and_the_end_reach_the_guest`, `› the_attach_is_the_native_monitors`; `replyBook.test.ts` |
| A13 | Pane output in a block is only its body: a block closes only on the `%end`/`%error` repeating its `%begin`'s guard, markers carry the aggregator's random token, and the block after a read's BEGIN (a capture, a list, a buffer or client read) is that read's output whatever it says. | safety | `control_mode/parser/block.rs`; `control_mode/state/markers.rs` | `pane_bytes_props.rs › a_blocks_body_is_whatever…` (property); `parser/tests.rs › a_block_closes_only_on_the_guard…`; `state_aggregator_props.rs › a_capture_lands_on_its_pane_whatever…`, `› a_reply_is_what_lies…` (properties); `pane_output_spoofs.rs › a_pane_printing_tmuxys_markers_cannot_stall…` (real tmux) |
| A14 | A capture refill leaves the emulator's cursor where tmux's was in the captured screen: the capture's BEGIN marker reads it in the capture's own command list, never a `list-panes` of another moment, so output after the capture continues from it. | safety | `control_mode/state/markers.rs` (`capture_command`), `control_mode/state/command_response.rs` (`on_capture`) | `tests_capture_cursor.rs › a_capture_refill_draws_later_output_from_the_cursor_of_the_captured_screen` |
| A15 | A pane on no client's screen (not in the session's active window, nor a float or sidebar; the window is the session's, which every client of the monitor shows) sends its screen and title changes at most once per `HIDDEN_PANE_EVERY`: the first at once, the latest when due, the monitor waking for it (`hidden_panes_due`); any other change to it, and all of it once its tab is shown, goes at once. A held pane stays in `prev_state` as last sent, so the delta that carries it holds every change since, and a client joining meanwhile is handed that copy (`to_client_state`). | liveness | `control_mode/state/hidden_panes.rs`, `control_mode/state/delta_emit.rs`, `control_mode/monitor/event_loop.rs` | `control_mode/state/hidden_panes/tests.rs › a_hidden_pane_sends_its_latest_frame_once_a_second`, `› a_held_pane_goes_at_once_when_its_tab_is_shown`, `› a_client_joining_while_a_pane_is_held_gets_it_as_last_sent`, `› only_a_hidden_screen_change_may_wait` (the monitor's wake at `hidden_panes_due` is —) |
| A16 | No state shows a window that only a notification (`%window-add`, `%window-renamed`) has announced, nor its panes, until list-windows reports its tags; the session's current window excepted. A chrome window made by `split-window ; break-pane -d ; set-option` is never drawn as a tab. | safety | `control_mode/state/stash_and_helpers.rs` (`to_tmux_state`), `control_mode/state/window_state.rs` (`WindowState::listed`, the flag M13 reads) | `state/tests_announced_windows.rs › a_dock_window_is_shown_only_once_listed_as_the_dock` (every order of the announcements) |
| A17 | A pane's geometry is the pane's, never its layout cell's: under `pane-border-status top`, read off the last `list-panes` (unknown before one, and on a window tmuxy is setting to something else), a cell on the window's top edge holds a pane a row lower and shorter, so a `%layout-change` and a list that agree ask no capture. | safety | `control_mode/state/border_row.rs` | `tests_border_row.rs › a_layout_names_the_pane_its_cell_holds_under_the_top_border_row`, `› a_border_row_no_list_has_shown_is_not_assumed` |
| A18 | A capture still on its way shows every change reported before its answer begins (tmux runs a client's commands in order and writes their output and its notifications in the order they happen), so a pane asked for again meanwhile is captured once; a change reported after it is captured again. | safety | `control_mode/state/window_state.rs` (`queue_captures`) | `tests_capture.rs › a_capture_on_its_way_shows_a_change_reported_before_its_answer`; `tests_rounds.rs › attaching_at_the_clients_size_captures_each_pane_once` |
| A19 | A `%window-pane-changed` naming a pane the state does not hold in that window re-lists the panes, so no state keeps a window whose active pane is none of its panes: tmux 3.2 tells of a swap-pane across windows (a pane-group switch from its script) by this alone, and the clicked member stayed parked, no pane active, until an unrelated re-list. | liveness | `control_mode/state/events.rs` (`WindowPaneChanged`) | `tests_panes.rs › an_active_pane_the_window_does_not_list_relists_the_panes` (example) |
| A20 | A mouse mode a pane's program set (tracking, any-motion `?1003h`, SGR-Pixels `?1016h`) survives a capture refill's parser rebuild, so the client's flags never flap between cells and pixels or hover and none; pixels, which tmux does not track, drop when `list-panes` says the pane tracks no mouse, so the next program gets cells unless it asks. | safety | `control_mode/state/pane_output.rs` (`fresh_terminal`, `forget_mouse_pixels`), `parsing.rs` | `tests_mouse_modes.rs › a_refill_keeps_any_motion_and_sgr_pixels`, `› list_panes_reads_any_motion_and_drops_pixels_when_tracking_ends`; `tests_hyperlinks.rs › a_refill_keeps_the_mouse_tracking_tmux_reports` |
| A21 | What a pane's output tells the host (clipboard writes, pictures, messages) is the same however tmux cut it into `%output` lines: of two clipboard writes too close together the first is kept, inside one step as across steps. | safety | `control_mode/osc.rs` (`copy_to_clipboard`), `control_mode/state/step_and_output.rs` | `fuzz_parsers.rs › output_one_byte_per_line_leaves_the_same_pane`, `› the_same_output_split_differently_leaves_the_same_screen` (properties); `› the_first_clipboard_write_of_an_output_wins_however_it_is_cut` (example) |
| A22 | No state shows a widget's marker as terminal text. A pane with no `@tmuxy-pane-widget` whose screen starts to show a marker, or its start, re-lists the panes and is sent with the marker row and every row under it blank until that list lands: `tmuxy-widget` tags the pane before it prints, and tmux answers in order, so the list carries the tag, and the marker goes out with it. A tagged pane's marker not whole yet is blank too. And a widget that runs keeps its marker on the screen: a preview draws a frame no taller than its pane, again when the pane is resized, and leaves the cursor on the last marker line, so neither a line it receives nor a shorter pane scrolls the marker off, and a pane collapsed to a row gets its marker back when it grows. | safety | `control_mode/state/widget_hold.rs`; `tmuxy-cli/bin/tmuxy/tmuxy-widget-preview` (`draw`) | `tests_widget_hold.rs › a_widget_marker_cut_anywhere_reaches_no_client_before_its_tag` (every cut of the marker over two outputs), `› a_tag_that_lands_between_the_halves_of_a_marker_shows_no_half`, `› a_capture_holding_a_marker_is_held_for_its_tag`, `› a_marker_with_no_tag_behind_it_is_drawn_once_tmux_answers`; `tests/14-widget-preview-marker.test.js › no frame of a preview opening shows its marker lines, for a document or a page`; `tests/14-widget-preview-emit.test.js › a page in a short pane stays the page however much it says, and when its pane gets shorter`; `cli-widget.test.js › a preview in a pane that is … draws a frame that fits it…`; `tests/14-widget-preview-stack.test.js › a preview collapsed in a stack keeps its name and icon in the tree, and comes back where the reader left it`; `tests/16-personalization-plugin-panels.test.js › a linked plugin's pane panel shows its program…` (the page panel, every frame read) |
| A23 | A window's layout is known from the window list, not only from `%layout-change`: a monitor attaching resizes only the current tab, so it hears nothing of another tab's shape, and without the layout a stack there had no cards and a folded pane picked did not open. | liveness | `control_mode/state/parsing.rs` (`parse_list_windows_line`) | `tests_stack.rs › a_stack_met_on_connecting_is_known_from_the_window_list_and_opens_the_pane_picked`; `2-layout-navigation-stack.test.js › two rows stacked → another tab current → the page left until the server lets go of tmux…` (real tmux) |

## M — monitor dispatch

In [INVARIANTS-MONITOR.md](INVARIANTS-MONITOR.md), the ledger's companion.

## H — agent hooks

| Id | Invariant | Kind | Stated in | Enforced by |
| --- | --- | --- | --- | --- |
| H1 | Hooks that race end on the last one's wanted state: one job at a time applies it, under a lock that names the job itself (never the hook that started it and has exited), so no waiter takes it from a live job and only its owner lets it go. | ordering | `tmuxy-cli/bin/tmuxy/agent-hook` (`apply`); `_lib` (`_lock_self`, `_lock_acquire`, `_lock_release`) | `cli-agent.test.js › a hook's job holds its lock as itself, so the last hook's state lands last` (example) |

## W — widget pages

| Id | Invariant | Kind | Stated in | Enforced by |
| --- | --- | --- | --- | --- |
| W1 | A change to a page's data file reaches the page in the frame it is in, with no new frame, so the page's own state survives; a missing, broken or oversized file changes nothing. | safety | `HtmlPreview.tsx` (`postData`); `previewDataBridge.ts` (`installData`) | `HtmlPreview.test.tsx › posts a change of data to the frame, and makes no new frame`; `tests/14-widget-preview-data.test.js › a write to the data file changes the live page, and the page keeps its own state` |
| W2 | A page's kept value and scroll position outlive its frame: a reload, a tab switch, a group switch and a zoom each bring the page back on them, and an entry goes with its pane or its file. | safety | `HtmlPreview.tsx`; `packages/tmuxy-ui/src/machines/app/actions/previewViews.ts` (`prunePreviewViews`); `previewViewBridge.ts` (`installView`) | `HtmlPreview.test.tsx › starts from what it was given, and hands the scroll position over on unmount`; `previewViews.test.ts › drops the entry when the pane closes or its preview tag goes`; `tests/14-widget-preview-view.test.js › a page that was not drawn (another tab, a hidden group member, behind a zoomed pane) comes back on the tab and the scroll it had` |

## X — the tmux connection and the router

In [INVARIANTS-CONNECTION.md](INVARIANTS-CONNECTION.md), the ledger's companion.

## S — server stream

In [INVARIANTS-SERVER-STREAM.md](INVARIANTS-SERVER-STREAM.md), the ledger's companion.

## C, Q and P — client stream stage, command queue and input, client model

In [INVARIANTS-CLIENT-MODEL.md](INVARIANTS-CLIENT-MODEL.md), the ledger's companion.

## U and L — UI-mode records, session lifecycle

In [INVARIANTS-UI-LIFECYCLE.md](INVARIANTS-UI-LIFECYCLE.md), the ledger's companion.

The `—` cells, and the parenthesised "(x is —)" partials, are the gaps: a new property test belongs there first.

## Related

- `docs/STATE-MANAGEMENT.md`, `docs/DATA-FLOW.md`, `docs/TESTS.md`, `docs/TMUX.md`
