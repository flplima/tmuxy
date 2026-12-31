# The plugin API: layouts

Part of [PLUGIN-API.md](PLUGIN-API.md), and held to the same rule: what is
listed here only grows, and `bin/ci/plugin-api.mjs` reads this page's tables
with its parent's.

A layout keeps the panes of a tab in shape: one large pane beside a column of
the others, say, whichever pane has the focus. A plugin ships it as a
WebAssembly module and names it in its manifest: `[[layouts]]`, with an `id`,
a `title`, and the module as `file` (a `.wasm` inside the plugin).

A tab asks for one by its full name, `<plugin>.<id>`, in the window option
`@tmuxy-layout`: `tmuxy tab layout <plugin>.<id>` sets it and `tmuxy tab
layout off` unsets it. The option is saved with the session. A name no
installed plugin has leaves the tab as any other.

## When it is asked

tmuxy asks when a pane of the tab gets the focus, opens or closes, when the
tab's size changes, and when the option or the plugin does. A zoomed tab is
left alone until it unzooms. The layout answers with where the panes go, never
with a command: tmuxy checks the answer and tells tmux.

## The module

It is built for `wasm32-unknown-unknown` and imports nothing, so it can read
no file, no clock and no pane. It exports:

| Export | Is |
| --- | --- |
| `memory` | Its memory |
| `tmuxy_alloc` | `(length: i32) -> i32`: room for a question of that many bytes |
| `tmuxy_layout` | `(at: i32, length: i32) -> i64`: answers the question written there; the high 32 bits are where the answer is, the low 32 its length |

Every question is asked of a fresh instance, so a module keeps nothing from
one to the next, and the same question must have the same answer: tmuxy
remembers answers.

## Questions and answers

Both are JSON. A question's `call` is one of these; an answer is an object,
and an empty one means there is nothing to do. A module ignores a field it
does not know and answers a `call` it does not know with `{}`.

| `call` | With | Asks | Answer |
| --- | --- | --- | --- |
| `arrange` | `layout`, `active`, `size` | For the tab in shape around the pane `active`. `size` is `[columns, rows]` when the tab is about to be resized, else `null` | `layout`, or nothing when it is in shape |
| `extra_rows` | `layout`, `active`, `screen` | How many rows taller than the screen, `screen` rows, to make the tab | `rows` |
| `draw` | `layout`, `active`, `settings` | How the tab is drawn, and where its panes can be dragged | `drawing`, or nothing to draw it as tmux has it |
| `undo` | `layout` | For the layout to leave when the tab no longer asks for this one, or its plugin is removed | `layout`, or nothing to leave it |
| `land` | `layout`, `active`, `pane`, `place` | For the tab with `pane` dropped at `place`, the `place` of a slot in its drawing | `layout`, or nothing to refuse |

`settings` is an object of the plugin's `[[settings]]` in force, by key, none
that is a secret; left out when there are none. Setting one with `tmuxy plugin
config` has every tab drawn again.

A `layout` is tmux's own string (`#{window_layout}`), its checksum included,
and a pane is its number (`3` for `%3`). An answer:

- holds every pane of the question's layout once. In another order, tmuxy
  swaps the panes into it;
- fills the window (`size` when given) exactly, one line or column of border
  between two cells;
- settles: asked to `arrange` its own answer, with no `size`, it has nothing
  to do.

## Drawing the tab

A `drawing` is data: the app draws it, and no plugin code runs in the browser.
Everything is optional, in cells of the grid on screen from its top left
corner, fractions allowed. A pane's header is the row over its text: the row
above its cell, or the first row of a cell at the top of the window.

| Field | Is |
| --- | --- |
| `looks` | An object of panes by number. `at` (`x`, `y`): the cell a pane's text starts on, its size kept. `box` (`x`, `y`, `width`, `height`): the box it is drawn in, header included. `inset` (`left` and `right`, in pixels): how far it stands in from that box. `opacity`: 0 to 1. `card`: drawn as a card behind the others. Cards may overlap, each as tall as the open pane: what shows of one is what the next one down, and the panes placed with `at`, leave |
| `motion` | `ms`, and `curve`, the four numbers of a CSS `cubic-bezier`: how a pane goes from one place to the next, comes and goes. 0 `ms` is no animation in the tab |
| `drags` | A list of the `panes` picked up together by a drag of any of them, and `not`, the places where dropping them changes nothing. A pane in none of these is dragged as in any tab |
| `slots` | Where they can be dropped, a list: the `place` `land` is asked with, `over` (a box: the first one under the pointer wins), and the line that shows it, along the `edge` (`top` or `bottom`) of the panes `along`, taken together |

A zoomed tab is drawn as tmux has it.

## Limits

| Limit | Value |
| --- | --- |
| `file` | 1 MiB |
| memory, per question | 16 MiB |
| work, per question | 20 million units, about one per instruction |
| answer | 64 KiB |
| `rows` | 10000 |
| `drawing` | on the grid; 256 slots, 200 pixels of `inset`, 1000 `ms` |

A module that traps, goes past a limit or gives a bad answer is turned off
until the plugins change (an install, an update, or `tmuxy config reload`
after the module's file did), and the tab stays as tmux has it. A bad answer
for a window too small to hold its panes in one row and in one column is
only not used. The reason is in `tmuxy plugin log
<plugin>`. `tmuxy plugin check <dir>` loads every module and says what is
wrong with one that cannot run.

## Writing one

In Rust, the `tmuxy-layout` crate (`packages/tmuxy-layout`) has the layout
tree, a trait with one required method, and a macro that writes the exports.
`packages/tmuxy-layout/examples/main_column.rs` is a layout whole, and
`bin/build-example-layout` builds it. Any language that compiles to a
WebAssembly module with no imports will do.

## Held by

`tmuxy_core::plugins` unit tests (`tests_layouts.rs`: every broken module, the
limits, the names), `packages/tmuxy-core/tests/main_column_layout.rs` (a real
tmux) and `tests/cli/cli-tab.test.js` (`tmuxy tab layout`).
