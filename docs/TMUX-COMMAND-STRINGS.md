# Command strings: aliases, placeholders and shell names

What happens to a command string between a binding, the client and the shell that runs it. Part of [TMUX.md](TMUX.md).

## `list-keys` Reports Aliases Already Expanded

A `command-alias` is a config-time convenience, not something the client ever
sees. `bind -n C-l tmuxy-nav-right` reads back through `list-keys` — the source
the frontend builds its binding table from — as the alias's **expansion**:
`run-shell "bash …/bin/tmuxy/nav right #{pane_id}"`, the data dir in place of
the `$TMUXY_DATA_DIR` the alias names.

This matters because the client classifies each binding's command to decide
whether it can predict the result optimistically
(`tmuxy-ui/src/domain/store/parseCommand.ts`). Anything it fails to recognise
becomes a `RawCommand` — correct, but unpredicted, so the user waits out the
full round trip instead of seeing the result on the next frame. Matching only
the alias spelling is therefore a silent latency bug, not a parse error: the
key still works, it is just several hundred milliseconds slower. Any classifier
that keys off a bound command must match the **expanded** form (and may accept
the alias too, for commands built in-code).

## Client-Side Placeholder Substitution

Independent of tmux's own expansion, the frontend substitutes `#{pane_id}`, `#{pane_width}`, and `#{pane_height}` in every command that arrives as a string (`SEND_TMUX_COMMAND`: a binding, a command typed at the prompt) with the active pane's values (`expandPaneFormats` in `machines/app/dispatch.ts`). This is deliberate — prefix-binding commands are written against these placeholders. Typed text and pastes are ops (`SendText`, `PasteText`), never strings, so a placeholder in them reaches tmux as typed.

## Free Text Goes After `--`

tmux reads a command's options until the first word that does not start with a dash, or until `--`. Free text standing where a command takes its operand (the data of `set-buffer`, the literal of `send-keys -l`, the new name of `rename-window`, the shell command of `split-window`) is read as flags when it starts with a dash (`-1`, `--help`), and tmux refuses the whole command ("unknown flag -1"). So such text always follows `--`: `operand` in `tmuxy-ui/src/domain/commandHelpers.ts`, `operands` in `tmuxy-core/src/argv.rs`, and `operand` in the CLI's `bin/tmuxy/_contract`. A paste staged in chunks puts `--` before every chunk, since a later one may start with a dash too. A flag's own argument (`-n name`, `-T title`, `-t target`) needs none: tmux takes the next word whole. tmux 3.2a reads options with BSD getopt and 3.3 onward with its own parser, and both end them at `--`. `freeText.test.ts` runs every op through a model of that parser (`tmuxy-ui/src/test/tmuxArgs.ts`): Q6 in [INVARIANTS-CLIENT-MODEL.md](INVARIANTS-CLIENT-MODEL.md). In the CLI's shell scripts the policy check `bin/ci/shell-argv.mjs` fails a tmux call whose first operand is an interpolated value with no `--` before it, and a `basename` or `dirname` without `--`.

## Text tmux Format-Expands

Some commands run their own argument through format expansion before using it: the new name of `rename-window` and `rename-session`, `new-session -s` and `-n`, `new-window -n`, a pane title (`select-pane -T`, `split-window -T`), `display-message`'s message, `run-shell`'s and `if-shell`'s command, and `set-option`'s value with `-F` (the list is `EXPANDED` in `tmuxArgs.ts`, from tmux's `cmd-*.c`). Free text there has every `#` doubled (`formatLiteral` in `tmuxy-ui/src/domain/commandHelpers.ts`, `format_literal` in `tmuxy-core/src/argv.rs` and in the CLI's `tmuxy-cli/bin/tmuxy/_contract`), but a run just before `[`, which tmux keeps as a style: a window renamed `#(id)` would otherwise run `id`, and one named `#S` take the session's name. `display-message` also reads its message as a time format, before the `#` ones, so free text there has every `%` doubled too (`tmuxy-core/src/notice.rs`). The model expands those arguments as tmux does, so `opArgv.test.ts` sees text that reached one unescaped come back changed. A name typed at the rename prompt is expanded, as at tmux's own `prefix ,`: the prompt fills the template in, and nothing of the client's stands between.

A start directory (`-c` of `split-window`, `new-window` and `new-session`) is expanded too, and against the session's focused pane, whatever pane `-t` names: `-c '#{pane_current_path}'` on a pane in a background tab gives the focused pane's folder. So a pane tmuxy makes from another (`tmuxy agent spawn`, `tmuxy pane group add`, the MCP's split, tab and float) reads that pane's folder first (`session::pane_path`, or the MCP's pane list) and passes it as text (`start_dir` in `tmuxy-core/src/argv.rs`). A folder given as text, such as `--cwd`, a session's start folder or the pane `stack new` reads, goes the same way: a folder named `a#Sb` would otherwise start in `a<session>b`.

## Bash Variable Conflicts

`GROUPS` is a bash built-in variable (array of user group IDs). Never use it as a custom variable name in shell scripts executed via `run-shell` — it silently contains the wrong value. Use `GRP_JSON` or similar instead.

## A Client Outside a UTF-8 Locale Prints Tabs as `_`

A tmux client whose locale is not UTF-8 (cron, a systemd unit, `docker exec`, `LC_ALL=C`) prints every tab of a `-F` answer as `_`, and every reader of a listing splits its fields on tabs: list JSON came out invalid with exit 0, and live panes read as gone. So every tmux client tmuxy starts passes `-u`: `tmux_argv`, `local_tmux_on` and `tmux_shell_line` in `packages/tmuxy-core/src/session.rs` (covering control mode `-CC`, one-off reads, `run-shell` inner clients and discovery), `_tmux`, `_run_safe` and `float-create` in `packages/tmuxy-cli/bin/tmuxy/`, and `tests/helpers/tmux-socket.js`. The CLI suite's mock tmux sanitizes a client without `-u` (`tests/cli/mocks/tmux`), CI runs the full CLI suite under `LC_ALL=C LANG=C`, and `packages/tmuxy-server/tests/cli_lc_all_c.rs` exercises the real CLI and server against real tmux under `LC_ALL=C LANG=C`.

## tmux 3.7a Format Expansion (Critical)

tmux 3.7a expands format strings (`#{...}`) in **more** places than earlier versions. The rules below hold on every supported version.

### `run-shell` expands its command string

`run-shell "..."` format-expands the whole string before handing it to the shell, against the **currently active pane** — so a nested `-F '#{pane_id}'` names that pane, not the one the inner command creates. Rule: inside any `run-shell` string, write `##{...}`, which the expansion halves to `#{...}` for the inner command; `shquote` in `packages/tmuxy-cli/bin/tmuxy/_lib` doubles every `#` it interpolates for this reason.

### `run-shell` hands its command no pane, and an outside client has none

The `tmux` a run-shell'd command runs is a client of its own, and run-shell does not set `TMUX_PANE` for it. A target-less `send-keys` or `break-pane` in there resolves as for any unattached client with no pane: to the session with the latest activity — which, once `pane group add` has parked a member in the hidden `__tmuxy_stash` session, is the stash. (Nothing bumps a session's activity back short of a client's key press; `select-window`, `set-option` and the rest leave it alone.)

Rule: `packages/tmuxy-cli/bin/tmuxy-cli` resolves the pane it acts on once per invocation when the caller has no `$TMUX_PANE` (a read-only `list-panes -a -f …`, preferring an attached real session, never the stash), exports it, and `run_safe` passes it to the inner client as `TMUX_PANE=%N tmux …` — tmux reads an unattached client's `TMUX_PANE` the way it reads a pane's own. Every `breakp` the CLI issues also names its destination session, `-t '#{session_id}:'`, expanded by run-shell for that pane. A caller's `$TMUX_PANE` counts only when `$TMUX` names the socket the CLI talks to: with `TMUX_SOCKET` naming another server, the same id there is a stranger's pane, so the CLI drops it, says so on stderr, and resolves as from outside any pane.

### `send-keys` expands its arguments in the v86 guest — and `##` does NOT protect valid variables

Through the v86 guest's console (tmux 3.7a on a serial line), `send-keys -l 'text'` format-expands the literal:

| Payload sent   | Pane receives                               |
| -------------- | ------------------------------------------- |
| `#{pane_id}`   | `%0` (expanded)                             |
| `##{pane_id}`  | `#%0` (still expanded!)                     |
| `#{not_a_var}` | `#{not_a_var}` (unknown names pass through) |
| `#(date)`      | `#(date)` (command formats not run)         |

Rule: split the literal into separate `send-keys -l` chunks at every `#`/`{` boundary, so the two characters never share a format context. The router does this for every transport (`split_format_literals` in `packages/tmuxy-core/src/tmux_compat.rs`, applied by `command_router::route_command`); the in-browser guests route through the same function, compiled to wasm. The native control-mode path has not been seen to expand typed text — `tests/1-input-interaction-keys.test.js` ("typed text reaches the shell verbatim") checks it on every tmux the suites run — and one rule for every transport means a tmux that starts expanding is covered already.

### Mouse-tracking panes eat pasted SGR sequences — inject with `send-keys -H`

On 3.7a, an SGR mouse sequence (`ESC [< b;x;y M`) delivered by `paste-buffer` to a pane whose application has enabled mouse reporting (`mouse_any_flag`) is consumed by tmux and never reaches the application, with no error. Rule: a synthetic mouse event goes as `send-keys -t <pane> -H <hex bytes>` — raw hex key bytes bypass both the paste path and 3.7a's `send-keys -l` expansion. The frontend builds these in `tmuxy-ui/src/domain/commandHelpers.ts` (`mouseReports`, for the `SendMouse` op). The keystroke batcher (`tmuxy-ui/src/infra/transport/keyBatching.ts`) keeps mouse reports in a batch of their own, joined only with other mouse reports, so a report is never merged into another send-keys: a `-H` token mid-keys is a key tmux does not know, and the whole command would fail. [MOUSE.md](MOUSE.md) has what the reports carry.
