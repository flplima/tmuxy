# Window and Pane Tags: Layout (`@tmuxy-layout`, `@tmuxy-tab-state`, the marked pane)

How a plugin's layout reshapes a tab, and tmux's marked pane on the wire. Part of [TMUX-TAGS.md](TMUX-TAGS.md), which has the full tag schema.

## A plugin's layout

`@tmuxy-layout` names a layout a plugin ships ([PLUGIN-API-LAYOUTS.md](PLUGIN-API-LAYOUTS.md)). `plugins/layouts.rs` runs its module and checks each answer, behind the `Arrangement` interface of `layout/arrange.rs`, which is all the monitor knows of it; `control_mode/monitor/layouts.rs` reads the modules again whenever `@tmuxy-plugins-rev` moves, which it does with a module's bytes. `control_mode/state/arrange_ops.rs` asks the layout and sends the answer as a `select-layout`. The layout tmux has comes with every `list-windows` row as well as with `%layout-change`, so a tab is arranged as soon as the server connects. It is asked on focus, layout and option changes, and an answer equal to what tmux has sends nothing, so the `%layout-change` its own command causes never echoes another. Zoomed windows are left alone.

A layout that puts the panes in another order has them traded by `swap-pane`: the monitor sends the line once and holds the window until its reply, which reads the window back (M15 in [INVARIANTS-MONITOR.md](INVARIANTS-MONITOR.md)). Unset, or its plugin removed, the panes stay where the layout's `undo` puts them (M24). The example, `packages/tmuxy-layout/examples/main_column.rs`, keeps the focused pane beside a column of the others.

### More rows than the screen

A layout may ask for rows past the client's (`Arrangement::extra_rows`), to draw some panes in less room than tmux gives them: the monitor sizes the tab's window taller by as many (`control_mode/monitor_core/sizing.rs`). The resize and the `select-layout` for the new size go to tmux in one batch, so tmux never shows the new height with the old rows. Every client resize recomputes it, whichever client the `@tmuxy-size` policy follows. Zoomed, the window is the client's size, and unzooming makes it taller again in the same batch as the relayout. A plain `tmux` client attached to the same session sees the taller window (every window is `window-size manual`), its bottom lines cut off; tmuxy accepts that.

### How it is drawn

How the tab is drawn and dragged comes from the layout too, as data checked by the core and sent with the window (`drawing`, read by `packages/tmuxy-ui/src/domain/layoutDrawing.ts`), so no plugin code runs in the browser. The client maps tmux's lines to the screen as looks (`domain/paneLook.ts`): a box in fractions of a row for each pane drawn in its own way, an inset for each side, a strength and a class, and maybe a duration and a curve for the panes' moves. The app draws from the look alone (`styles/pane-look.css`) and moves the panes itself. Every box drawn or hit-tested (`paneBox`, the grid's extent, the dividers) is the mapped one, so the wire carries tmux's geometry only.

### A pane dropped in it

A layout says two things of a drag (`domain/layoutDrag.ts`): the panes it lifts, and, for the pointer's cell, the place a release would put them and the line that shows it; the app does the rest (`machines/drag/layoutDrop.ts`). The release sends `tmuxy-layout-drop <pane> <place>`, a verb tmux does not have. The monitor asks the layout for the shape that makes (`MonitorCore::command`, `Arrangement::land`). `select-layout` fills its cells with the window's panes in the order tmux lists them, whatever ids the string names, so the panes are first swapped into the new order (`swap-pane -d`), then the layout set and the keyboard given back to the open pane, all in one control-mode line. A `%layout-change` names cells, not the places in tmux's list, so the monitor keeps the order the swaps made and the next move swaps from it. A place that changes nothing draws no line and sends nothing. Where the layout names no place, the drag is the plain one (a rest swaps). With Shift held a drag is about pane groups, as any pane's is.

## A pane one row tall

A widget in a pane one row tall is still one. One row cannot hold the marker `tmuxy-widget` printed, so tmux pushes it into the history; the client keeps the widget it last saw under the same `@tmuxy-pane-widget` meanwhile (`machines/selectors/paneWidget.ts`), so the tree and the header keep its name and icon, and keeps the widget mounted, hidden, under the header (`components/WidgetPane.tsx`), so a preview made taller shows where the reader left it instead of reading it again. A pane already one row tall when the client first sees it has no widget to keep: the tag alone names it, a `pending` widget with the widget's name and icon and no body, drawn once a taller pane brings the marker back from the history. A stale tag over a shell therefore reads as the widget while the pane is one row, and as the shell once it is taller.

## Tabs an older tmuxy stacked

tmuxy once stacked panes itself, on tabs tagged `@tmuxy-collapsible`, with every row but the active one folded to a line. A tab met with that tag, on a running server or restored from a snapshot, has it removed and its first-level rows made even, once, and the person is told that stacks are a plugin's now (`control_mode/state/legacy_stack.rs`). The repair goes after a release or two.

## What plugins keep on a tab

`@tmuxy-tab-state` holds `<plugin>.<key>=<value>` words with a space between them, for every plugin at once ([PLUGIN-API.md](PLUGIN-API.md#state-on-a-tab)). `tmuxy tab state` replaces one word inside tmux (`set-option -F` over the option's own value), so two writers at once both land. `tmuxy-core/src/tab_state.rs` reads it, leaving out what is not such a word; it goes to the app as the window's `tab_state`, beside `layout_name`, and a plugin action's `checked` and `disabled` are read from the two (`ruleHolds` in `packages/tmuxy-ui/src/domain/plugins.ts`).

## The marked pane

tmux's marked pane (`select-pane -m`, cleared with `select-pane -M`; `prefix m` / `prefix M` by default) is carried on the wire as `#{pane_marked}` in the fixed tail of the monitor's `list-panes` format, so a mark set from any client — a plain `tmux` too — shows in every tmuxy client. The UI draws a flag in the pane header and the sidebar tree row and an outline on the pane (`--pane-marked-border`, themed). The pane context menu offers _Mark/Unmark Pane_, _Swap with Marked Pane_ and _Join Marked Pane Here_, which run bare `swap-pane` / `join-pane`: without `-s`, tmux takes the marked pane as the source.
