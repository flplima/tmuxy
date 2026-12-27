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
