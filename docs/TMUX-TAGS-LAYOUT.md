# Window and Pane Tags: Layout (`@tmuxy-collapsible`, the marked pane)

How a collapsible stack is reshaped, and tmux's marked pane on the wire. Part of [TMUX-TAGS.md](TMUX-TAGS.md), which has the full tag schema.

## Collapsible panes

A window tagged `@tmuxy-collapsible` keeps only the **first-level** row that holds the active pane expanded; every other first-level row collapses to one line per pane, which the UI draws as just the header. "First level" is the root of tmux's layout tree when it is a vertical stack (`[…]` in `#{window_layout}`): a row that is itself a nested split collapses as a unit and keeps its inner proportions, and navigating among panes inside the expanded row changes nothing.

The backend owns the reshaping (`tmuxy-core/src/layout.rs`, `collapsible_layout_commands` in `control_mode/state.rs`): it parses the layout string, edits the first-level heights, re-serialises it with tmux's checksum and sends `select-layout`. It runs on focus changes, layout changes and option changes, and is idempotent, so the `%layout-change` its own command causes never echoes another. Zoomed windows are left alone.

A widget in a collapsed row is still one. One row cannot hold the marker `tmuxy-widget` printed, so tmux pushes it into the history; the client keeps the widget it last saw under the same `@tmuxy-pane-widget` while the pane is collapsed (`machines/selectors/paneWidget.ts`), so the tree and the header keep its name and icon, and keeps the widget mounted, hidden, under the header (`components/WidgetPane.tsx`), so expanding a preview shows it where the reader left it instead of reading it again. A pane already collapsed when the client first sees it has no widget to keep: the tag alone names it, a `pending` widget with the widget's name and icon and no body, drawn once expanding the pane brings the marker back from the history. A stale tag over a shell therefore reads as the widget while its row is collapsed, and as the shell once it is open.

PANE mode's `s` (`tmuxy-stack`) sets the option and adds a full-width row below (`split-window -v -f`); its `S` (`tmuxy-stack-toggle`) flips it, and turning it off evens the first-level rows back out. The tab's context menu toggles the same option.

## The marked pane

tmux's marked pane (`select-pane -m`, cleared with `select-pane -M`; `prefix m` / `prefix M` by default) is carried on the wire as `#{pane_marked}` in the fixed tail of the monitor's `list-panes` format, so a mark set from any client — a plain `tmux` too — shows in every tmuxy client. The UI draws a flag in the pane header and the sidebar tree row and an outline on the pane (`--pane-marked-border`, themed). The pane context menu offers _Mark/Unmark Pane_, _Swap with Marked Pane_ and _Join Marked Pane Here_, which run bare `swap-pane` / `join-pane`: without `-s`, tmux takes the marked pane as the source.
