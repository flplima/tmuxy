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
| `tmuxy.call(name, args)` | Asks the app to run the method `name` the page's plugin declares for this page (see Page methods below), `args` one JSON object (left out: `{}`). Returns `true` once the app has it, `false` when the page calls faster than its budget: 10 at once, then 5 a second, apart from the emit and keep budgets. Throws a `TypeError` for a name that is not a string of 1 to 40 characters or arguments JSON cannot hold, and a `RangeError` for arguments over 16,384 bytes as JSON. **The page gets no answer**, not even whether the method ran or failed: a method changes the page's data file, and the page sees that through `tmuxy.onData`. |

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

## Page methods

A plugin names what an agent may ask of one of its pages in `[[methods]]`
entries. The table lists the keys; a method is a program the user accepted
when the plugin was installed, so a call asks no question.

| Key | Meaning |
| --- | --- |
| `page` | The page, a path inside the plugin by the rule a `[ui]` page panel's `page` has: `.html`, not absolute, no `..`. Resolved with links followed. |
| `name` | The method's name: lowercase letters, digits and `-`, at most 40. Unique for its page. |
| `title` | Optional. One line, at most 80 characters, for a menu entry. |
| `args` | Optional table of argument name to type. The types are `string`, `number`, `boolean` and `json` (any JSON value); a trailing `?` lets a call leave the argument out. Names are letters, digits, `_` and `-`, at most 40; at most 16 arguments. No `args` key: the method takes none. |
| `command` | An argv, `command[0]` a path inside the plugin, by the rule a `[[cli]]` command has. Never a shell line. |
| `platforms` | Optional, as on `[[cli]]`. |

A method with a `title` and no required argument (no `args`, or every argument
marked `?`) is also an entry of the pane's menu, labelled with its title and
placed before "Close Preview", and a row of the command palette while that
pane is the active one. Choosing it calls the method with `{}`. A method that
needs arguments has no entry, since nothing asks for them yet; a page calls it
with `tmuxy.call`, an agent with `tmuxy pane call`.

A pane has the methods of its page when it shows a preview (its
`@tmuxy-pane-widget` is `preview`) and the file in `@tmuxy-pane-preview`,
links resolved, is a method's `page` of an installed plugin. A page that is
no plugin's has none.

A call's arguments are one JSON object, at most 64 KiB as text. Before
anything runs, every argument without `?` must be there, each must have its
type, and no other key may be there; the error names the argument. Then the
command runs in the plugin's directory with the environment of
[PLUGIN-API.md](PLUGIN-API.md#the-environment-of-a-command), and:

| Of a call | Value |
| --- | --- |
| stdin | The arguments as one line of JSON, then end of input. |
| `TMUXY_TARGET_PANE` | The pane showing the page. |
| `TMUXY_PAGE_DATA` | The pane's data file; not set when the page has none. |
| context `trigger` | `method`, with `method` (its name) and `page` (its path as declared). |
| stdout | The answer, at most 1 MiB; the rest is dropped and the caller told. |
| stderr | Kept for the caller to show, at most 64 KiB. |
| deadline | 10 s unless the caller says, waiting for its turn included. Past it the command's process group is killed and the call fails with "timed out after Ns". |

One call runs at a time per pane, so two never write the data file together.
The call is one line in the plugin's log.

Who can call, by door:

| Door | Reaches it by | Arguments | Answer |
| --- | --- | --- | --- |
| The command line | `tmuxy pane call` ([PLUGIN-API.md](PLUGIN-API.md#the-cli)) | 64 KiB | stdout and the status as exit code |
| An agent | the MCP tools `pane_methods` and `pane_call` ([MCP.md](MCP.md)) | 64 KiB | status, stdout and stderr |
| The app | the host commands `pane_methods` and `call_page_method`: the page's own `tmuxy.call`, and a titled method's menu entry and palette row | 16 KiB | nothing on exit 0, else an error saying why |

All three go through one helper in `tmuxy-core` (`packages/tmuxy-core/src/preview/methods.rs`), so the
checks and the nudge cannot differ. The app's door keeps at most four calls
in flight per pane (one running, three waiting for the pane's lock) and
refuses a fifth at once with "too many calls waiting"; the MCP endpoint keeps
the same cap. A view-only client and a guest cannot call; they may list.

When a call's command ran, whatever its status, the page is told to look at
its files now: one empty line is typed into the pane, only while the pane
still runs the preview (the check is in the same tmux command list), and the
preview, which looks at its data file once a second, looks at once. A pane
whose preview ended is a shell and is never typed into. The nudge is best
effort: one that fails fails nothing.

