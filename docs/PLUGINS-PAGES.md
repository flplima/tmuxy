# Plugin pages

A companion of [PLUGINS.md](PLUGINS.md): a plugin whose UI is an HTML page in
a pane. What a page may rely on is in
[PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md).

## Two-way pages

A plugin's UI can be an HTML page shown in a pane with `tmuxy open`. State
goes into the page in its data file (`page.data.json` beside it, or
`--data`): the plugin writes it again and the page gets the new value in
`tmuxy.onData`, with no reload, so what the page keeps in its own state
stays. A plugin's `page` panel names the file with its `data` key, in the
plugin's state dir ([PLUGINS-UI.md](PLUGINS-UI.md#its-pane-and-page-panels)).
What the page keeps for itself (`tmuxy.keep`, read back as `tmuxy.view`) survives a reload. The page file changes only when the view does, and then the preview
reloads, scrolled where the reader was. Data comes out of the page as lines:
`tmuxy.emit(value)` in the page types `{"emit":<value as JSON>}` into the
pane, and `tmuxy pane listen` hands each line to a handler. The pattern, in
the action's command:

```sh
render >page.data.json                             # the first state; page.html holds the view
tmuxy pane listen "$TMUX_PANE" | handler >>"$TMUXY_PLUGIN_STATE_DIR/handler.log" 2>&1 &
exec tmuxy open page.html
```

The listener goes first and waits for the preview (10 s at most), so it
misses no line; it ends when the preview does (Ctrl+C, or the pane closed),
and with it the handler's input. The handler reads one JSON object a line,
acts, and answers by rendering `page.data.json` again. Its output goes to a file,
not the pane, where the preview draws. A line is what a page said, so the
handler treats it as data from an untrusted source: parse it, never run it.
`tmuxy.emit` returns `true` once the line is handed to the app, `false` when
the page emits faster than 20 at once then 10 a second (that one is
dropped), and throws for a value JSON cannot hold or longer than 16 KiB as
JSON; [PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#preview-pages) has the contract.

## Methods

`tmuxy.emit` is a line with no name, no schema and no answer. For one named
thing an agent may ask of the page's plugin, the plugin declares a method:
a `[[methods]]` entry naming the page, the method, its arguments by type
and the command that does it (the keys are in
[PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#page-methods)). A method is a
program the plugin ships, like an action's, run once per call: it reads the
arguments as one line of JSON on stdin, changes what it must (usually the
page's data file, which `TMUXY_PAGE_DATA` names, so the page updates with no
reload) and prints its answer on stdout. A page that shows a file a plugin
opened holds at most 1 MiB of it as data; for a big file the method pages
through it: it reads `TMUXY_PAGE_SOURCE`, the file, and writes the next rows
into the data file.

An agent, or a script, lists a pane's methods with `tmuxy pane call <pane>
--list` and calls one with `tmuxy pane call <pane> <method> '<json>'`. The
arguments are checked against the declaration before the command starts, and
a refused call runs nothing and says which argument is wrong or which methods
the page has. One call runs at a time per pane, with a deadline of 10 seconds
(`--for` changes it) past which the command and what it started are killed.
It needs only the tmux server, no client attached. The MCP tools
`pane_methods` and `pane_call` do the same for an agent, and the app has two
host commands for them. The page's own door is `tmuxy.call(name, args)`; the fixture's page shows the loop: a button calls `rename`, the method rewrites the data file, and the page draws the new value in `tmuxy.onData`, in the same page. The page gets no answer from the call. When a
method's command has run, whatever its status, the page is told to look at
its data file at once, without waiting for the preview's next second. Writing the data file by
renaming a new one over it keeps a page that reads it from seeing half a
write.

`tests/fixtures/plugins/e2e-methods` is a plugin with one page, its data file
a button that calls `rename`, and methods that rewrite the file, fail, or never end.

An agent that opened a page checks it with `tmuxy pane capture` (or the MCP
`pane_capture`): the answer is the page's file as written, and under `--json`
its data file's path and value, read on the host with no client attached. What
a page draws with its own script is not in it, only what the files say.

## Opening a file type

A plugin can show a file type that `tmuxy open` does not: an `[[openers]]`
entry names the extensions, the page and the command that turns the file into
the page's data.

```toml
[[openers]]
extensions = ["csv", "tsv"]
page = "pages/table.html"
command = ["bin/rows"]
```

`tmuxy open x.csv` runs `bin/rows` with the file's path as its last argument,
and the page shows what it prints as `tmuxy.data`, again each time the file
changes. When several plugins claim one type, `tmuxy open` asks once and keeps
the answer ([PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md#openers) has the keys,
the rules and `tmuxy plugin open-with`).

It is not a `[[link_handlers]]` entry. A link handler takes a click on a path
or a URL in a pane's output and runs an action in a new surface; an opener
takes `tmuxy open <file>` and shows a page in that pane. A plugin can have
both.
