# Sidebar Panels

The panels a sidebar column switches between. Part of [TMUX-SIDEBARS.md](TMUX-SIDEBARS.md), which holds the two columns themselves; the config side is [CUSTOMIZATION.md](CUSTOMIZATION.md) (`sidebar.left`, `sidebar.right`, the `panel` kind).

## The model

There are still two columns, each one chrome window holding one pane. What changed is what a column shows: a list of `panel` items, from `ui.toml` and the defaults, in its area. With no `ui.toml` each side has one panel and nothing looks different: `core.panel.tree` on the left, `core.panel.shell` on the right.

| View | Who draws it | What the column's pane runs |
| --- | --- | --- |
| `builtin` | tmuxy (the tree, `core.panel.tree`; no other built-in panel exists yet) | the tree widget, which only holds the column's place |
| `list` | tmuxy, from the rows its `exec` prints | the same place holder |
| `pane` | the pane's own program: the default shell without an `exec`, else the argv | that program |
| `page` | the preview widget, as `tmuxy open` draws a page | the preview widget on the HTML file, run from the config dir |

The panel a column shows is the window's `@tmuxy-sidebar-panel` ([TMUX-TAGS.md](TMUX-TAGS.md)), so every client shows the same one and it survives a reload. Unset, or naming a panel the area no longer has, it is the first. The client that picks a panel shows it at once and holds its pick until the tag changes (the echo of its write, or another client's pick). A session snapshot saves the pick with the column's window, and a restore puts the tag back: the column shows the panel it showed. A snapshot from before the pick was saved has no tag, so its columns show their first panel, and so does a pick the layout no longer has.

## The switcher

With more than one panel on a side, the column's title (in the app header) starts with one button a panel: its icon, or the first letter of its title. A click runs `core.sidebar.<side>.show-panel` with the panel's id, which is also what `tmuxy ui run core.sidebar.left.show-panel id=<panel>` sends from a key binding or a script. Showing a panel of a shut column opens it and leaves the keyboard where it was.

The title names the shown panel: the session (with the session switcher) for the tree, the program for a terminal, the panel's title otherwise.

## Keys

A drawn panel (`builtin`, `list`) takes the column's keys itself, on either side, as the tree always has: nothing typed reaches the pane behind it. A `pane` or `page` panel's pane gets them, as the right column's terminal always has. The keyboard owner carries which (`drawn` on a sidebar owner, `machines/selectors/keyboard.ts`), so switching the panel of a focused column hands its keys to the new one.

A `list` reads the tree's keys: `j`/`k` and the arrows move, `l`/`→` opens a row with children and `h`/`←` folds it or goes to its parent, `Enter` (or a click) runs the row's action, `q` closes the column. Past the last level, `l` leaves the left column and `h` the right one, toward the panes.

## A list's rows

The server runs the `exec` of a `list` panel with the same scheduler, runner and limits as an `exec` item (`tmuxy_core::host::ui_exec`): on its `interval`, killed at its `timeout`, only while a client is attached, in the config dir for a `user.` item. The output must be one JSON array; `ui_layout::read_rows` keeps what is safe to draw and drops the rest: a row without a `label`, an icon that is not one plain word, an action that is not an id, an argument that is not a string, number or boolean. A list keeps at most 500 rows, four levels deep. A run that does not print an array fails, keeps the last rows and counts in `tmuxy ui explain`. The rows reach every client as the item's value in the `ui-values` event, and are drawn as text.

## A hidden panel keeps running

A `pane` or `page` panel's pane is its own. Each such pane carries `@tmuxy-panel` = `<side>/<panel id>/<session>`, and the pane that holds the column while a drawn panel shows carries `<side>/host/<session>`. The column's window holds the shown one; the others are parked in the stash session (`__tmuxy_stash`), the one pane groups park their hidden members in. The monitor lists only grouped panes there and group sweeps kill only grouped orphans, so a parked panel is invisible and safe.

Showing a `pane` or `page` panel is two steps, both in band on the client's own connection:

1. A query lists every pane on the server with its tag and whether it is parked (`PANEL_PANES_QUERY` in `domain/ui/panels.ts`).
2. One command list (`PlaceSidebarPanel`, built by `panelPlacementCommands` in `domain/commandHelpers.ts`): when the panel's pane is parked, a `swap-pane -d` with the column's pane, which keeps the session's current window; otherwise a `split-window -d` beside the column's pane running the panel's command, a `break-pane -d` of the old pane into the stash (made first when it does not exist yet), and the new pane's tag. A column pane with no tag (one a restore or an older version made) is tagged as the side's default first, so it can be found again.

The window keeps its id and its tags (`@tmuxy-sidebar-cols`, `@tmuxy-sidebar-hidden`, the pick) through all of it; only its pane changes. A column made while a `pane` panel is picked starts with that panel's pane. A restored column is one of those: the snapshot holds the column's own pane (the tree widget, or the shell) and the pick, never the panel's program, and the client starts the program once it has both the window and its first layout (`reconcilePanelsOnLayout`): before that layout it knows only the defaults, where the pick names no panel. One pane runs it. The restore makes the window a sidebar as its very last step, with the pick already on it: a client reads the pick at the moment the window turns into a column, and anything the restore did to the column after that would race the client's placement.

A plugin's `pane` or `page` panel runs `tmuxy ui panel-run <id>` in its pane, which reads the program or page from the plugin's own manifest at each start ([PLUGINS-UI.md](PLUGINS-UI.md)). A later layout that takes away the panel a column shows (its plugin removed) asks for the server's panes again: the column gets the side's first panel's pane back (the host's, for a drawn one), and a `kill-pane` follows for every pane, shown or parked, of that side's plugin panels in the session that the layout no longer has (`gonePanes`). A `user.` panel's pane is never killed this way.

What this does not do yet:

- A panel's program that exits takes the column's window with it, as the right column's shell always has; the next show starts it again.
- A session that is killed leaves its parked panel panes in the stash, and so does a session renamed while it had some: the tag names the session.
- A pane panel starts in the active pane's directory, or in the config dir when its program is named relative to it (`./x.sh`).
