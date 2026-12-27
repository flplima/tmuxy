# Widgets

Panes that draw something other than a terminal. Part of [ARCHITECTURE.md](ARCHITECTURE.md).

## Widgets

A **widget** is a React component rendered _in place of_ a pane's terminal. The pane is a real
tmux pane running a real process — it can be focused, navigated into, resized and closed like any
other — but what it draws is a component, not cells.

A pane declares itself a widget by printing a marker line: `__TMUXY_WIDGET__:<name>`, which
`packages/tmuxy-cli/bin/tmuxy/tmuxy-widget` emits before passing stdin through. The frontend finds
it in the pane's content once for every surface that asks — the body, its header tab and icon, the
tree row, the pane menu (`selectPaneWidget`, `machines/selectors/paneWidget.ts`, over
`domain/paneWidget.ts`) — joining the rows a pane narrower than the marker wraps it over, and
holding the answer while the pane's content is not captured yet (a resize, a group switch).
Everything the pane prints after the marker is the widget's content — the channel a widget's script uses to hand it a payload. The marker alone is
not enough: it is pane output, and anything a pane prints could forge it, so `tmuxy-widget` also
tags the pane with `@tmuxy-pane-widget` out of band before printing, and the frontend renders a
widget only when that tag names the same one (see [SECURITY.md](SECURITY.md) and the option
schema in [TMUX.md](TMUX.md)). The tag rides `list-panes`, which the pane subscription asks for
about once a second, while the marker arrives at once; so the aggregator holds a pane with no tag
whose screen starts to show a marker: it lists the panes again at once and sends the pane with the
marker row and every row below it blank until tmux answers. The answer carries the tag the script
set before printing, and the marker goes out with it, so no frame draws the marker lines as text
(`control_mode/state/widget_hold.rs`, A22 in [INVARIANTS.md](INVARIANTS.md)). Keeping the marker on
the screen while the widget runs is the script's half: one that prints more than once draws frames
no taller than its pane, again when the pane is resized, and leaves the cursor on its last marker
line, as the preview does (`draw` in `packages/tmuxy-cli/bin/tmuxy/tmuxy-widget-preview`). The
process must stay
alive; closing the pipe fires the wrapper's EXIT trap, which clears the marker and hands the pane
back to a shell. That is what ctrl+c in a widget pane does.

| Widget      | Started by                                                                                                                                                                                | Content it reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tree`      | `tmuxy widget tree`                                                                                                                                                                       | none — the tabs/panes tree is derived from state the app already holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `customize` | View > Customize…, the palette, or `tmuxy ui run core.customize.toggle`: the app's `OpenCustomize` op runs `tmuxy-widget-customize` in a new tab, named Customize while it holds the pane | none. The panel is drawn from the layout the app holds, and its buttons send the app's own `edit_ui_layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `preview`   | `tmuxy open [--net] [--no-theme] [--data <file>] [file]` (alias: `tmuxy widget preview`; without a file, `index.html` or `README.md` in the current directory)                                            | `__FILE__:<name>`, `__REV__:<fingerprint>` and, for a page with a data file, `__DATA__:<fingerprint>` (`missing` while there is no file) — the file's name and lines rewritten in place whenever the page's file, or its data file, changes (inotify where there is one, a poll every second otherwise; a poll reads the file only when its time or its folder's says it may have changed, and every 30 seconds regardless). The file itself never travels in pane output: the widget reads it with `read_preview`, which tmux authorises (below). A markdown document is drawn by the app, mermaid fences as diagrams and YAML front matter as a block of its own above it, in the theme's colours; an HTML page is drawn in a sandboxed frame, in the theme's colours unless `--no-theme` |

### Customize: a widget the app draws

`tree` and `customize` are drawn by the app itself: their script prints the marker and then sleeps, and the component reads the app's own state and sends the app's own events. Nothing travels through the pane. A picture of a tab (the hover card, the overview's cards: `components/TabShot.tsx`) has no screen to scale for any widget pane, so it draws the widget's icon and title on the pane's background instead. That is what Customize needs: the live layout, and an edit per click. A preview is the other shape, a file read and drawn under a sandbox.

Customize is a pane like any other: it splits, moves, groups, zooms, floats and closes with its ✕ or `tmuxy pane kill`, and the tree and its header show it as Customize with a cog. There is one a session. The action selects the one there is (`SELECT_PANE`, which switches its tab or swaps it in from a group); with none, `OpenCustomize` splits the pane the user is in and breaks the new pane into its own tab. tmux makes the one-a-session call, not the client: the command runs only while no pane of the session is tagged `customize`, and tags the new pane as it makes it, so two clients that run the action at once (a `tmuxy ui run` reaches every client) still make one. The tab is not given a name, which tmux would keep after the pane left: it gets an `automatic-rename-format` of its own that says Customize while one of its panes is tagged `customize`, and otherwise is the format every tab has (read when the tab is made). So the name follows the widget: it goes when the pane closes or leaves, or when Ctrl+C ends the widget and its tag goes with it, and a tab the user renamed, which tmux no longer renames, keeps its name. The panel scrolls in the pane's box, and a held row scrolls it near that box's edges. While the pane holds the keyboard the focus is in the panel: Tab walks its controls and Enter presses them, a plain key reaches no shell, and a chord (the prefix, pane moves, Ctrl+C) goes on to the app as in any widget pane. Ctrl+C ends the widget and leaves a shell, as it does for every widget. Escape lets go of a held row and does nothing else. A reload draws the pane again, and a session restore runs it again without asking (`session_snapshot::CUSTOMIZE_WIDGET`, which the client writes as the pane's `@tmuxy-pane-restore`).

### A preview: what it reads, and the page it frames

A preview's path is a pane option, `@tmuxy-pane-preview`, written by `tmuxy-widget-preview` out of band like the widget tag, and the widget asks for the document by naming its pane, never a path (`read_preview`, both transports, `tmuxy_core::preview`). What it links — stylesheets, scripts, images, fonts — it may read only from the document's own folder. Why, and what else holds, is [What a Preview Reads](SECURITY-WIDGETS.md#what-a-preview-reads).

A new rev is the cue to read the document again; the old one stays on screen meanwhile, and on a failed read, so a save never blanks the pane. A markdown document is replaced inside the scroller it was drawn in, so the reader stays where they were. A page is composed by the client (`components/widgets/preview/previewPage.ts`) — its local resources inlined as code and `data:` URLs, the theme and a small bridge script put first — staged with the backend, and loaded by the frame from a URL that carries the page's own policy as a header. A page's data file is read by the widget (`read_preview_data`, naming the pane, as `read_preview` does) whenever the `__DATA__:` fingerprint changes, and its JSON text goes into the page as a message to every frame the widget holds (`HtmlPreview.tsx`, `previewDataBridge.ts`): the first page waits for the first read, so `tmuxy.data` is set before its scripts run, and a frame that has just loaded is sent the current text again. A data change never makes a new frame, so the page's own state survives. A failed read keeps the last value and draws nothing over the page. A new composition is a new URL in a new frame, opened at the scroll position the bridge last reported. It loads under the page on screen, which goes once the new one is drawn (or after a second, if it is still loading), so a page rewritten often does not blink.

The frame is the same hole in the event surface the old browser widget was, and it is handled the same way: the pane is activated from the focus moving into the frame (`components/useFramedPaneFocus.ts`), and the pane's content takes no pointer while the app is dragging a divider or a pane. The keyboard is the page's while the user is in it, so the bridge sends a Ctrl or Alt chord pressed there back to the app, replayed on the pane: Ctrl+C reaches `WidgetPane` and ends the widget, the prefix reaches the keyboard actor. In the markdown view the pager keys scroll (`j`/`k`, space and `b`, `ctrl-d`/`ctrl-u`, `g`/`G`) when focus is not inside a form control, and any other plain key outside a form control stops at the widget rather than being typed into a pane where nothing reads it. Interactive `<input>`, `<select>` and `<textarea>` controls in a markdown preview send one JSON line (`{"input":…,"type":…,"value":…}`) to the pane as the user changes them, and a page's `tmuxy.emit(value)` sends `{"emit":…}` through the bridge. tmux types a line only while the pane still previews (`SendPreviewLine`, [SECURITY-WIDGETS.md](SECURITY-WIDGETS.md#what-a-preview-reads)); `tmuxy-widget-preview` reads its terminal without line editing, prints each line under `__REV__:` (cut to the pane's width), and appends it whole to the pane's message log in the state dir, which `tmuxy pane listen` streams to a plugin ([PLUGINS-PAGES.md](PLUGINS-PAGES.md#two-way-pages)).

### A pane group's header

A group shares one header between its members: each gets an equal share of the width, its icon (which opens the pane menu) and title at the left of that share and its own ✕ at the right, with the member not in view dimmed by a darker ground. No line runs over the header, and only the member in view is boxed in the pane's edge (the focus colour while the pane has the keyboard): the line under the header, between the tabs and the pane's text, is that edge under every member, and the pane's outline stops beside a parked member at either end, so the edge touches no parked member's top or sides (`packages/tmuxy-ui/src/styles/pane-group-edge.css`). Per-member controls are what let a parked member be closed without showing it first. An ungrouped pane keeps the plain shape: its icon (the pane menu's button) and one title across the header and its buttons at the header's own right edge.

### A parked widget's name

A pane PARKED in a pane group streams no content, so there is no widget to ask for a title — all a group's tab strip has for it is tmux's `pane_title`. `packages/tmuxy-cli/bin/tmuxy/tmuxy-widget` therefore announces the widget's name over OSC 2 when it starts, so a parked member reads as `tree` rather than as the CLI's own path, and hands the title back on exit.

### A widget's definition

A widget is a **definition**, not just a component, so it can furnish the parts of the pane
chrome it does not own: its tab `icon`, a `selectTitle` for the tab, and a `selectMenuItems`
section that leads the pane's menu. Each is a pure function of machine context plus the pane's
widget content, so a menu that is not the widget's own child can still ask the widget what it can
currently do. Adding a widget means writing a definition and registering it in
`components/widgets/builtins.ts`; no shared component needs to learn its name.

Registering puts the component in `WidgetFrame` (`components/widgets/WidgetFrame.tsx`), the base
every widget is drawn in: the pane's terminal type, a box no wider than the pane that clips what
overflows it, and "Loading..." while the widget's code loads. A widget scrolls inside that box,
and says its own waiting and failures with `WidgetMessage`.

Widget state that outlives a render belongs in the app machine rather than in the component, so
the menu and the pane read the same source of truth. See [STATE-MANAGEMENT.md](STATE-MANAGEMENT.md).
