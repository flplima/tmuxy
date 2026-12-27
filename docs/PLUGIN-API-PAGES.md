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
| `tmuxy.data` | The data file's value, parsed from JSON, set before the page's own scripts run. `undefined` when the page has no data file, or the file is not there or not readable yet. A getter on the frozen `tmuxy` object. |
| `tmuxy.onData(fn)` | Calls `fn(value)` each time the data changes, with the new value; not for the value the page started with. Returns a function that stops it. Throws a `TypeError` when `fn` is not a function. A listener that throws is reported to the console and the others still run. |
| `tmuxy.keep(value)` | Saves one JSON value for this page. Returns `true` once the app has it, `false` (the value dropped) when its JSON is over 16,384 bytes or the page keeps faster than its budget: 20 at once, then 10 a second, apart from the emit budget, so a page that keeps on every scroll uses none of its emits. Throws a `TypeError` for a value JSON cannot hold. |
| `tmuxy.view` | The value last kept, parsed from its JSON, set before the page's own scripts run; `undefined` when nothing was kept. After a `keep` that returned `true` it reads as that value (a copy, not the object passed); after one that returned `false` it is unchanged. A getter on the frozen `tmuxy` object. |

A page's data file is the JSON file `tmuxy open` reads for it: `--data <file>`
if given (any folder, written before or after the page opens), else
`<page>.data.json` beside an HTML page (`report.html` reads
`report.data.json`). With `--net`, and for a markdown document, there is no
file unless `--data` names one for a page. The file holds one JSON value, at
most 1 MiB, and is a regular file. A change reaches the page in the frame it
is in: nothing reloads, so the page's own state stays. The page gets the
latest value, not every write, and the same text twice is one change. A
missing, broken or oversized file changes nothing: the last value stays, no
listener runs. The page never names the file.

What a page keeps outlives its frame: the app holds the value, and the page's
scroll position, for the pane and the file it shows. A page drawn again (its
file or the theme changed) or brought back after it was not drawn (another
tab, a hidden member of its group, behind a zoomed pane) opens with
`tmuxy.view` set and scrolled where it was. It is held per client, in memory:
another client, a reload of the app, a restart and a pane that shows another
file start with nothing, and it goes when the pane closes or stops being a
preview. It is never sent to the server and never typed. A keep never makes
a new frame.

The app types the line only while the pane runs the preview: a line emitted
after the preview ended goes nowhere. A markdown document's form controls
type `{"input":<name>,"type":<type>,"value":<value>}` the same way.
`tmuxy pane listen` prints every such line, one per line; a plugin must ignore
an object whose key it does not know.
