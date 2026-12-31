# tmuxy-layout

What a [tmuxy](https://tmuxy.sh) layout plugin is written with: tmux's layout
string as a tree (`parse`, `Node`, `serialize`), the `Arrangement` trait, and
`export_layout!`, which makes the crate a module tmuxy can load.

1. Make a `cdylib` crate that depends on this one.
2. Implement `Arrangement`: only `arrange` is required.
3. `export_layout!(MyLayout);`
4. `cargo build --release --target wasm32-unknown-unknown`
5. Name the `.wasm` in the plugin's `[[layouts]]`.

A layout that goes by its plugin's `[[settings]]` draws with `draw_with`, which
is given them.

[examples/main_column.rs](examples/main_column.rs) is one, whole. What a module
is asked, what it must answer and its limits are in
[docs/PLUGIN-API-LAYOUTS.md](../../docs/PLUGIN-API-LAYOUTS.md).
