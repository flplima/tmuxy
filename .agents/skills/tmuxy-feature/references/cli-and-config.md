# CLI verb, config option and tag

Part of [tmuxy-feature](../SKILL.md). Tmux argument rules: [tmux-arguments.md](tmux-arguments.md).

## CLI verb

Work whose logic is tmuxy-core's belongs in a `tmuxy-verbs` verb; the script only resolves target and caller and forwards. See `packages/tmuxy-cli/README.md`.

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `packages/tmuxy-verbs/src/lib.rs` + a `*_cli.rs` beside it | Add the clap verb and its logic with Rust tests; gate async-transport verbs on `native` so guests still build | [enforced by `bin/lint-gate`] the clippy step builds the verbs without `native`; tests are memory |
| 2 | `packages/tmuxy-cli/bin/tmuxy-cli` and `bin/tmuxy/cli-*.sh` | Dispatch the noun and verb; add it to the usage block's Commands list | [enforced by `bin/ci/mirrors.json`] a dispatched verb missing from `--help`, for the nouns listed there |
| 3 | `packages/tmuxy-cli/bin/tmuxy/_contract`, `packages/tmuxy-core/src/cli_contract.rs`, `packages/tmuxy-verbs/src/cli_json.rs` | Exit codes, `--json` answers, `--help` without side effects, labels through `_resolve_target`, `_die_usage` before any tmux call | [enforced by `tests/cli/cli-help.test.js › tmuxy %s --help answers without running the command`] help only; exit codes and JSON need your own CLI test |
| 4 | the script | `find_server_cmd` finds the binary; mutations through `_run_safe`; caller's pane named | [memory only] |
| 5 | new script files | Shell must pass shellcheck and run on macOS: bash 3.2, BSD tools, login shells named `-zsh` | [enforced by `bin/lint-gate`] shellcheck; macOS behaviour only by the `macos-tests` job |
| 6 | `tests/cli/cli-<noun>.test.js` | Success, each failure's exit code, `--json`, an ambiguous or missing target changes nothing | [memory only] |
| 7 | `packages/tmuxy-server/tests/` | A verb that mutates is also tested against a real tmux | [memory only] |
| 8 | `packages/tmuxy-server/src/mcp.rs`, `docs/MCP.md` | Only if agents over MCP should have it | [enforced by `bin/ci/mirrors.json`] a tool missing from the MCP doc table |
| 9 | `docs/FEATURES*.md` | A row naming the `tmuxy <noun> <verb>`, with its test | [enforced by `bin/ci/features-catalog.mjs`] |
| 10 | `docs/CLI*.md` | Run `npm run gen:cli-doc`; never edit by hand | [enforced by `bin/ci/cli-reference.mjs`] run by the policy step, not by pre-commit |
| 11 | `.agents/skills/tmuxy/SKILL.md` | The cheat sheet agents read through `tmuxy skill` | [memory only] |

## Config option or @tmuxy tag

An option the user sets, or a tag tmuxy writes on a window or pane.

| # | Files | Do | Check |
| --- | --- | --- | --- |
| 1 | `constants/tmux_options.rs` | One constant with a doc comment saying scope, values and who writes it | [enforced by `bin/ci/homes.json`] only for the literals it lists: add a rule for a new tag written in more than one language |
| 2 | `packages/tmuxy-core/tests/generated_constants.rs` | Export it to the UI and the scripts if they need it; regenerate with `UPDATE_GENERATED=1` | [enforced by `packages/tmuxy-core/tests/generated_constants.rs › the_cli_file_is_tmuxy_cores_values`] stale files only, not a missing export |
| 3 | `packages/tmuxy-core/assets/tmuxy.defaults.conf` | A user option gets its default here | [enforced by `packages/tmuxy-core/tests/conf_templates.rs › every_shipped_config_parses`] |
| 4 | `constants/tmux_formats.rs` | A tag the client reads needs a list column or a subscription: tmux announces no `@` option change | [enforced by `packages/tmuxy-core/tests/silent_changes_subscribed.rs › a_mark_and_the_pane_options_tmuxy_reads_are_reported`] for the options that test names: add yours |
| 5 | `packages/tmuxy-core/src/tmux_compat.rs` | A script that writes it marks its `run-shell` line `TMUXY_EFFECT=relist-windows` (or `settle`) when no subscription covers it | [memory only] |
| 6 | `packages/tmuxy-core/src/theme.rs`, `domain/wire.ts`, `machines/app/appearance.ts`, `machines/app/context.ts` | An appearance or behaviour option travels with the theme settings; an older server may omit it | [enforced by `machines/app/context.ts`] types: a new context field names its slice; the rest of the chain is memory |
| 7 | `packages/tmuxy-core/src/session/state.rs` | A menu that changes it adds a `ManagedOption`, so it persists | [enforced by `packages/tmuxy-core/src/session/state.rs`] the match arms, by the compiler; adding it to `ALL` is memory |
| 8 | `packages/tmuxy-core/src/session_snapshot.rs`, `docs/SECURITY-CONTENT.md` | Decide whether a restore brings it back | [memory only] |
| 9 | `packages/tmuxy-core/assets/config-README.md`, `docs/TMUX-CONFIG.md`, `docs/TMUX-TAGS.md` | The user's option table; the tag schema table | [memory only] |
| 10 | `docs/FEATURES*.md` | The option in a row's Config / Tag column | [enforced by `bin/ci/features-catalog.mjs`] options set in the defaults conf only |
| 11 | `docs/PLUGIN-API.md` | Only if plugins may rely on it; it can never be removed then | [enforced by `bin/ci/plugin-api.mjs`] removals and changes, once listed |
