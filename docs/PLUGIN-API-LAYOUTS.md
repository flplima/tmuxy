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
| `extra_rows` | `layout`, `active` | How many rows taller than the screen to make the tab | `rows` |
| `undo` | `layout` | For the layout to leave when the tab no longer asks for this one | `layout`, or nothing to leave it |
| `land` | `layout`, `active`, `pane`, `place` | For the tab with `pane` dropped at `place`, a number that means what the layout says | `layout`, or nothing to refuse |

A `layout` is tmux's own string (`#{window_layout}`), its checksum included,
and a pane is its number (`3` for `%3`). An answer:

- holds every pane of the question's layout once. In another order, tmuxy
  swaps the panes into it;
- fills the window (`size` when given) exactly, one line or column of border
  between two cells;
- settles: asked to `arrange` its own answer, with no `size`, it has nothing
  to do.

## Limits

| Limit | Value |
| --- | --- |
| `file` | 1 MiB |
| memory, per question | 16 MiB |
| work, per question | 20 million units, about one per instruction |
| answer | 64 KiB |
| `rows` | 1000 |

A module that traps, goes past a limit or gives a bad answer is turned off
until the plugins are read again (an install, an update, `tmuxy config
reload`), and the tab stays as tmux has it. The reason is in `tmuxy plugin log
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
