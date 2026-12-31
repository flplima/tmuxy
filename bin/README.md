# bin/

Scripts for working on tmuxy: the dev loop, environment setup, and the checks
CI runs. Nothing here ships in a release. The `tmuxy` CLI itself is
`packages/tmuxy-cli/`.

The top level is what a person or an agent runs by hand. `bin/ci/` is what the
workflows and the lint gate run for you.

## Top level

| Script               | Purpose                                                                                                                                                                                                      | Run by                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `bootstrap`          | First run in a fresh checkout: `npm ci`, the extra rustup targets, a placeholder UI `dist`, and a `~/.local/bin/tmuxy` link to this checkout's CLI when no `tmuxy` is there yet.                             | You, once; the devcontainer; the cloud agent's setup workflow            |
| `dev-server`         | The dev server (`cargo watch` + Vite HMR on port 9000, tmux socket `tmuxy-dev`) with `run`, `start`, `stop`, `restart`, `status` and `logs`. Stops every process it spawned, not only itself.                | `npm start`, `npm stop`, `npm restart`, `npm logs`                       |
| `e2e`                | The E2E suite on this checkout's own port and tmux socket, without the shell's tmux or login, so two worktrees run it at once. `TMUXY_E2E_TMUX_BIN` names another tmux; `--print` shows the values.          | `npm run test:e2e`, you                                                  |
| `install-dev-tools`  | The tooling on top of `npm ci` and Rust that an agent's environment needs: apt extras, `cargo-watch`, `agent-browser`, and with `--full` the Tauri driver and `wasm-bindgen`.                                | The devcontainer image; the cloud agent's setup workflow                 |
| `lint-gate`          | The one list of what is formatted, linted, type-checked and clippy'd. `format` rewrites; `check [<step>...]` is read-only; `steps` lists the step names.                                                     | The pre-commit hook (`format`), the pre-push hook, CI's `lint` job       |
| `record-tmux-corpus` | What the local tmux writes on a control-mode connection, from its own server and socket, into `tests/corpus/tmux-<version>/` for `tmux_corpus.rs` to replay.                                                 | You, once per tmux version                                               |
| `new/`               | The scaffolds: a CLI verb with its test and catalog row, or a user option ([docs/FEATURES.md](../docs/FEATURES.md#adding-a-feature)).                                                                        | `npm run new:verb`, `npm run new:option`                                 |
| `sandbox`            | One permission-skipping agent per isolated container behind one loopback port: `build`, `up`, `preview`, `claude`, `collect`, `down` ([docs/SANDBOX.md](../docs/SANDBOX.md)).                                | You                                                                      |
| `toolchain`          | The versions and package names every environment is built with, written once: Node, tmux, rust targets, the Tauri driver, `wasm-bindgen`, apt package sets. Also builds tmux, and macOS's bash, from source. | CI's composite actions, the Dockerfile, `bootstrap`, `install-dev-tools` |

## bin/ci/

### The policy check

`npm run check:policy` runs `bin/ci/policy.mjs`, the `policy` step of the lint
gate. It holds a few rules itself (no tmux subprocess beside control mode, no
blind waits in the suites, workflow invariants) and calls one module per rule
for the rest:

| Module                    | Rule                                                                                                                                                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doc-paths.mjs`           | Every path and CI job name a doc quotes exists.                                                                                                                                                                                                                   |
| `cli-reference.mjs`       | `docs/CLI*.md` match the CLI's `--help` (run by the `policy` step, which builds the server it needs).                                                                                                                                                             |
| `duplication.mjs`         | Duplicated lines may not grow past the count in `ratchets.json`.                                                                                                                                                                                                  |
| `features-mcp.mjs`        | Every row of `docs/FEATURES*.md` names its MCP tool or says why not; every tool has a row; undecided rows only go down.                                                                                                                                           |
| `file-token-limit.mjs`    | No tracked file is over 5,000 tokens (bytes / 4).                                                                                                                                                                                                                 |
| `homes.mjs`, `homes.json` | Each shared fact and each dangerous call (a spawned process, a tmux command) is written only in the files allowed to.                                                                                                                                             |
| `import-cycles.mjs`       | The UI has no import cycles.                                                                                                                                                                                                                                      |
| `invariant-enforcers.mjs` | Each `file › title` in an `Enforced by` cell is a real test title; `—` and file-only cells only go down.                                                                                                                                                          |
| `plugin-api.mjs`          | The plugin API only grows: code and doc against `plugin-api.snapshot.json`.                                                                                                                                                                                       |
| `lockfile-version.mjs`    | `package-lock.json` gives the root and each workspace the version its `package.json` does.                                                                                                                                                                        |
| `workflow-pins.mjs`       | Every remote action is pinned to a commit sha, every `cargo install`, `cargo binstall` and `npm install -g` in CI and its install scripts to a version, no download is piped into a shell, every runner is a release, and every cache key names the runner image. |

`complexity.mjs` is a lint-gate step of its own (`complexity`), since it lints
the UI a second time: the count of long and branchy functions may not grow
past `ratchets.json`.

`commit-msg.mjs` is the `.github/commit-msg` hook, and the `lint` job's check
of a pull request's title: the `[missed-by:]` and `[invariant:]` tags.
So is `shell-traps.mjs` (with `shell-mask.mjs`, which blanks what a shell does
not run): empty arrays under `set -u`, and `grep -q` at the end of a pipe under
`pipefail`.

### What the workflows run

| Script               | Purpose                                                                                                                                     | Workflow                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `apt-get`            | `sudo apt-get` with a 10-minute deadline and retries, since apt can hang with no output until the job times out.                            | Every job that installs packages              |
| `ci-changes.mjs`     | From the files a push changed, says which long jobs (desktop, v86 probe, audit) it can skip. The one reader of the workflows' path filters. | `lint-and-tests.yml`, the release's `wait-ci` |
| `e2e-plan.mjs`       | Turns `tests/e2e-suites.json` into the E2E job matrix for a tier (`commit`, `full`).                                                        | `lint-and-tests.yml`                          |
| `nightly-matrix.mjs` | The tmux matrix's verdict: the files to run again, each version's results, and what the night reports.                                      | `nightly-tmux-matrix.yml`                     |
| `nightly-issue`      | Keeps one tracking issue per nightly workflow: `report` comments or opens it, `resolve` closes it after three consecutive clean nights.     | `nightly-v86.yml`, `nightly-tmux-matrix.yml`  |
| `plugin-index.mjs`   | Builds the plugin index: every public repository tagged `tmuxy-plugin` whose manifests pass `tmuxy plugin check`.                           | `plugin-index.yml`, every six hours           |
| `wait-for-server`    | Waits until an http URL answers 2xx, or a `tcp://host:port` accepts a connection.                                                           | Every job that starts a server first          |

### Tests

A `*.test.mjs` file tests the script beside it and runs with `npm test` (the
`scripts` project in `vitest.config.mjs`). Three of them cover more than one
file:

| Test                       | Holds                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `ci-supply-chain.test.mjs` | The workflow pins, the Dependabot settings, and where the release build's signing secrets go.                             |
| `crate-graph.test.mjs`     | The path filters in the workflows match cargo's crate graph (`packages/tmuxy-core/tests/generated/crate-graph.gen.json`). |
| `toolchain.test.mjs`       | Nothing names a Node release of its own instead of asking `bin/toolchain`.                                                |

## Adding a script

- Something a person runs goes at the top level; something only a workflow or
  the lint gate runs goes in `bin/ci/`.
- A version or a package name goes in `toolchain`, never in a workflow.
- A new repo rule is a module in `bin/ci/` that `bin/ci/policy.mjs` imports, with
  its test beside it.
- Add a row here.
