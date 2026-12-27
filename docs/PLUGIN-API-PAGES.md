# The plugin API: pages

Part of [PLUGIN-API.md](PLUGIN-API.md), and held to the same rule: what is
listed here only grows, and `bin/ci/plugin-api.mjs` reads this page's tables
with its parent's. How a plugin uses a page is in
[PLUGINS-PAGES.md](PLUGINS-PAGES.md).

## Preview pages

A page shown with `tmuxy open` gets one global before its own scripts run:

| In the page | What it does |
| --- | --- |
| `tmuxy.emit(value)` | Types `{"emit":<value>}` and Enter into the page's own pane, `value` as one line of JSON (every character outside printable ASCII a `\uXXXX` escape). Returns `true` once the app has it, `false` when it is dropped: more than 20 at once, or 10 a second after that. Throws a `TypeError` for a value JSON cannot hold (`undefined`, a function, a cycle, a BigInt) and a `RangeError` for one over 16,384 bytes as JSON. |

The app types the line only while the pane runs the preview: a line emitted
after the preview ended goes nowhere. A markdown document's form controls
type `{"input":<name>,"type":<type>,"value":<value>}` the same way.
`tmuxy pane listen` prints every such line, one per line; a plugin must ignore
an object whose key it does not know.
