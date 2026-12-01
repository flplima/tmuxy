# Terminal protocol

Part of [tmuxy-feature](../SKILL.md). An escape sequence a program in a pane prints, or a query it expects answered. Read `docs/RICH-RENDERING.md` and, for the pane's threat model, `docs/SECURITY-CONTENT.md`.

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | a real tmux, 3.2a and 3.8 | First find out what tmux does with the sequence: passes it, eats it, or answers it itself | [memory only] |
| 2 | `packages/tmuxy-core/src/tmux_compat/caps.rs` | A behaviour that differs by version is a capability; unknown means the oldest | [enforced by `packages/tmuxy-core/tests/tmux_caps.rs › the_version_tmux_reports_is_read_as_its_own_and_its_swaps_as_caps_say`] on the versions the nightly matrix runs |
| 3 | `control_mode/osc.rs`, `control_mode/state/pane_output.rs`, `packages/vt100/` (note it in `PATCHES.md`) | Parse it; cap every length and count; a sequence split across two reads parses the same | [enforced by `packages/tmuxy-core/tests/fuzz_parsers.rs › the_same_output_split_differently_leaves_the_same_screen`] screen state; add a target for a new parser |
| 4 | `constants/tmux_options.rs` | State the program learns from tmuxy goes in an `@tmuxy-*` option: [config recipe](cli-and-config.md#config-option-or-tmuxy-tag) | [memory only] |
| 5 | the reply path | A reply is typed into the pane: rate-limit it, never echo program text, and answer once with several clients attached | [memory only] |
| 6 | the wire | What the client draws is a [wire field](wire-and-backend.md#new-wire-field), including capture, reconnect and scrollback | [memory only] |
| 7 | `components/terminal/`, `machines/app/actions/` | Draw or act on it; keep the cell grid. A browser clipboard write or window open needs a user gesture in Safari and Firefox | [memory only] |
| 8 | `packages/tmuxy-wasm/src/lib.rs` | The in-browser guest parses with the same core | [enforced by `bin/lint-gate`] clippy-wasm compiles it; behaviour is memory |
| 9 | `tests/3-rendering-protocols*.test.js` or `tests/1-input-interaction*.test.js` | A program prints it in a pane, the screen shows it; programs that ask live in `tests/helpers/` | [memory only] |
| 10 | `docs/RICH-RENDERING.md`, `docs/MOUSE.md`, `docs/TMUX-KEYS.md`, `docs/TMUX-VERSION-BUGS.md`, `docs/SECURITY-CONTENT.md`, `docs/FEATURES-APP.md` | The protocol table, the version row, what a hostile pane can do with it | [memory only] |
