# Tmuxy Documentation

This directory contains architectural and design documentation for the tmuxy project. It is written for both **human developers** and **AI coding agents** (Claude Code, Copilot, etc.) that work on this codebase.

The guide for people who **use** tmuxy is `docs/wiki/`, published to the [GitHub wiki](https://github.com/flplima/tmuxy/wiki) by `.github/workflows/publish-wiki.yml`. Unlike the docs here, its pages are how-tos with snippets.

## Start here

**Three programs over one crate.** `packages/tmuxy-core` is the library: the control-mode parser and state aggregator, the command router, the host runtime every program embeds. Around it sit the web server `packages/tmuxy-server` (Axum: SSE out, HTTP POST in), the desktop app `packages/tmuxy-tauri-app` (the same core over Tauri IPC) and the CLI — shell scripts in `packages/tmuxy-cli/bin/tmuxy/` behind the dispatcher `packages/tmuxy-cli/bin/tmuxy-cli`, with the verbs that need Rust in `packages/tmuxy-verbs`. The browser guest is the same core with no server at all: `packages/tmuxy-wasm` (the core compiled to wasm) reading a real tmux inside v86, which the demo site `packages/tmuxy-demo` and the v86 stories run.

**The UI is four layers.** `packages/tmuxy-ui/src` is `domain/` (pure: wire schemas, ids, ops) → `infra/` (the transport, the store, the platform) → `machines/` (XState) → `components/` (React), and an import only points down the list; ESLint's `no-restricted-imports` holds it. The table of what each layer may import is `packages/tmuxy-ui/README.md`.

**One op table.** `packages/tmuxy-ui/src/domain/commands.ts` is the only place a tmux command's syntax is spelled (`TmuxOp` → `toTmuxCommand`); UI code builds an op and dispatches it. Which commands may travel which way is `packages/tmuxy-core/src/command_router.rs`, and every transport calls it.

**Generated files** are never edited by hand:

| Files | Regenerate with | Stale means |
| --- | --- | --- |
| `packages/tmuxy-ui/src/domain/tmuxyConstants.gen.ts`, `packages/tmuxy-cli/bin/tmuxy/_options`, every `.gen.json` | `UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants` (the full list is `packages/tmuxy-core/tests/generated_constants.rs`) | that test fails |
| the JSON in `packages/protocol-fixtures/` | `UPDATE_PROTOCOL_FIXTURES=1 cargo test -p tmuxy-core protocol_fixtures` (`packages/protocol-fixtures/README.md`) | `tmuxy-core/src/host/protocol_fixtures.rs` fails |
| `packages/tmuxy-ui/src/stories/fixtures/gen/` | `node scripts/record-story-fixtures.mjs` from `packages/tmuxy-ui`, against a release build of the server | nothing: the stories replay what was last recorded |

**Names carry their kind:**

| Pattern | Is | Example |
| --- | --- | --- |
| `<slice>_<verb>` | an app-machine action, prefixed with the slice whose fields it writes | `layout_selectTab` |
| `*Live` | an Effect Layer | `HttpTransportLive` |
| `*Actor`, `*Machine` | an XState callback actor, a child machine | `sizeActor`, `dragMachine` |
| `select*` | a selector over machine context | `selectKeyContext` |
| `.gen.` | generated (table above) | `tmuxyConstants.gen.ts` |
| `_name` | a CLI file that is sourced, not a command | `_lib`, `_options`, `_contract` |
| `*_cli.rs` | a `tmuxy-verbs` verb module | `group_cli.rs` |
| `tests_*.rs` | the test file beside the Rust module it tests | `session/tests_doctor.rs` |

**Reading order:** [ARCHITECTURE.md](ARCHITECTURE.md) → `packages/tmuxy-ui/README.md` → [ARCHITECTURE-INDEX.md](ARCHITECTURE-INDEX.md) → the doc for your area, from the guide below.

## How to Use These Docs

**Before and after a task:** read the docs for the area you are changing, and update them when the behavior they describe changes (`AGENTS.md` has the rule). Key constraints, such as every tmux command going through control mode, are written here because they prevent crashes and data loss.

**On the website:** [tmuxy.sh](https://tmuxy.sh) serves every doc here for agents that cannot clone the repository. `/llms.txt` is a small index, one line per user guide and doc; `/docs/<NAME>.md` is one doc; `/llms-full.txt` is all of them, each under its canonical GitHub URL; `/search.json` is one entry per section, to fetch once and filter (the site is static: no query endpoint). `packages/tmuxy-demo/scripts/agent-docs.mjs` builds them with the site, and a link between docs whose anchor names no heading fails the unit tests.

## Document Guide

Every file in this directory. A doc that outgrew the size cap (below) continues in companions named after it, listed under it.

### Core Architecture

| Document | What it covers | When to read it |
| --- | --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | High-level system overview: components, how they interact, key design decisions, file structure | Starting any work on the project; onboarding |
| [ARCHITECTURE-WIDGETS.md](ARCHITECTURE-WIDGETS.md) | Panes that draw something other than a terminal: the widget registry, the tree and the preview | Adding or changing a widget |
| [ARCHITECTURE-INDEX.md](ARCHITECTURE-INDEX.md) | Compact feature-to-files lookup index optimized for retrieval by AI agents | Quickly locating implementation entry points |
| [STATE-MANAGEMENT.md](STATE-MANAGEMENT.md) | The backend Rust state (AppState, SessionConnections, TmuxMonitor, StateAggregator, MonitorCommand, StateEmitter) and the app machine's connection lifecycle; its context, actors and optimistic updates are the two companions below | Changing state handling, adding events, modifying the machine, or working on the Rust backend |
| [STATE-MANAGEMENT-ACTORS.md](STATE-MANAGEMENT-ACTORS.md) | The app machine's context, its actors and child machines, and how the code is split | Adding an actor or a context field |
| [STATE-MANAGEMENT-UPDATES.md](STATE-MANAGEMENT-UPDATES.md) | Optimistic updates (`TmuxClientModel`), read-only focus, keystroke routing, user-facing errors, React integration | Changing a prediction, a reconcile verdict or what the user sees of a failure |
| [DATA-FLOW.md](DATA-FLOW.md) | SSE/HTTP protocol, adapter pattern, delta protocol, connection lifecycle, keyboard input flow | Working on client-server communication or the adapter layer |
| [DATA-FLOW-DEPLOYMENTS.md](DATA-FLOW-DEPLOYMENTS.md) | The Tauri transport, real-world deployment scenarios and the extra HTTP endpoints | Deploying, or touching the desktop IPC |
| [DESKTOP.md](DESKTOP.md) | What only the desktop app has (trackpad gestures, GUI windows, window chrome, native menus, other servers) and why | Working on the Tauri app, or wondering why the web build lacks something |
| [DEVICE-PAGES.md](DEVICE-PAGES.md) | The pages an e-reader and an Apple Watch get instead of the app | Changing either page |
| [PHONE.md](PHONE.md) | The phone layout: the tab strip, the key row, the bar that zooms or folds the terminal, the bottom view, held sideways, and what a finger does | Anything a phone shows or touches |

### tmux Integration

| Document | What it covers | When to read it |
| --- | --- | --- |
| [TMUX.md](TMUX.md) | Control mode architecture, command routing rules (which commands must use control mode vs. safe as subprocesses), `new-window` crash workaround, flow control | Any work involving tmux commands, pane/window operations, or shell scripts |
| [TMUX-TAGS.md](TMUX-TAGS.md) | The `@tmuxy-*` window/pane tag schema: floats, hidden windows, mirrors, window filtering | Any tag read or written |
| [TMUX-TAGS-GROUPS.md](TMUX-TAGS-GROUPS.md) | `@tmuxy-group-id`, `@tmuxy-group-pos`, the `__tmuxy_stash` session, `tmuxy_core::groups` | Pane groups and their order |
| [TMUX-TAGS-LAYOUT.md](TMUX-TAGS-LAYOUT.md) | `@tmuxy-collapsible` and the marked pane | Collapsible stacks |
| [SUB-AGENTS.md](SUB-AGENTS.md) | Agents that start and wait on other agents in panes: `agent spawn` and `agent wait` | An orchestrator, `@tmuxy-spawned-by`, `@tmuxy-agent` |
| [SCREEN-RULES.md](SCREEN-RULES.md) | A state for agents without hooks, from their screens, and why it never overwrites a declared one | Agents with no hooks (Gemini CLI, Aider…), the socket watch |
| [AGENT-SETUP.md](AGENT-SETUP.md) | `tmuxy agent install`: what goes where for each agent, and what `status` says of it | Adding an agent, changing the hooks or the skill, `tmuxy agent status` |
| [TMUX-SIDEBARS.md](TMUX-SIDEBARS.md) | The two sidebar columns, `tmuxy pane send -t` and `tmuxy pane ask`, all built on the tags | The tree, the dock, cross-pane sends, questions to the person |
| [TMUX-SIDEBAR-PANELS.md](TMUX-SIDEBAR-PANELS.md) | The panels a sidebar column switches between, and how a hidden panel's program keeps running | `list`, `pane` and `page` panels, the stash |
| [TMUX-CONFIG.md](TMUX-CONFIG.md) | The dedicated socket, the config chain, session groups, servers and client-side key tables | The socket, the config chain and pins, PANE/TAB modes, remote servers |
| [PROFILES.md](PROFILES.md) | Named sets of the menus' settings, one per tmux session, and the Default Profile that changes nothing | Profiles; settings that differ by session |
| [TMUX-KEYS.md](TMUX-KEYS.md) | The bytes a program in a pane receives for a key: extended keys, by tmux version | Shift+Enter or another modified key not reaching a program |
| [TMUX-VERSION-BUGS.md](TMUX-VERSION-BUGS.md) | Version-specific tmux behaviour tmuxy depends on or works around, 3.2 to HEAD | A bug that shows on one tmux version |
| [TMUX-COMMAND-STRINGS.md](TMUX-COMMAND-STRINGS.md) | What a command string goes through: aliases read back expanded, the client's placeholders, free text after `--`, shell names to avoid | A binding the client does not predict, a placeholder in a command, a script run by `run-shell` |
| [PROMPT-MARKS.md](PROMPT-MARKS.md) | The shell's prompts (OSC 133): how their rows are read from tmux, the marks and the jump in the scrollback, Copy Last Output | Working on prompt marks, the jump between prompts, or Copy Last Output |
| [ACTIVITY.md](ACTIVITY.md) | The activity inbox: every pane that declared a state, across sessions, by urgency, and the jump to the one that needs you | Working on the inbox, cross-session attention, or `prefix A` / `U` |
| [COPY-MODE.md](COPY-MODE.md) | Client-side copy mode: vi keys, scrollback loading, entry/exit, key files | Copy mode, scrollback, or its keys |
| [COPY-MODE-SEARCH.md](COPY-MODE-SEARCH.md) | Copy mode search: `/` `?` `n` `N`, the prompt, smart case, loading all history first | Copy mode search |
| [COPY-MODE-SELECTION.md](COPY-MODE-SELECTION.md) | Mouse selection held to one pane, the selection menu, copy on select | Mouse selection or copying |

### Extending

| Document | What it covers | When to read it |
| --- | --- | --- |
| [CUSTOMIZATION.md](CUSTOMIZATION.md) | The design for config-driven chrome: items, areas, actions, `when`, the layout layers and `ui.toml` | Changing what a menu, bar, tab, pane header or sidebar holds; adding an area, an item kind or a context key |
| [CUSTOMIZATION-STATUS.md](CUSTOMIZATION-STATUS.md) | What of it ships today | Before promising a change |
| [PLUGINS.md](PLUGINS.md) | Plugins: the manifest, the install gate, how an action runs, with companions [PLUGINS-GUARDS.md](PLUGINS-GUARDS.md) (guards) and [PLUGINS-PAGES.md](PLUGINS-PAGES.md) (pages) | Writing or installing a plugin |
| [PLUGINS-UI.md](PLUGINS-UI.md) | A plugin's `[ui]` table and presets: its items in the layout, `tmuxy preset` | Adding items or a look from a plugin |
| [PLUGIN-API.md](PLUGIN-API.md) | The plugin API — the one surface that only grows (a change needs `api = 2`), with companions [PLUGIN-API-PAGES.md](PLUGIN-API-PAGES.md) (pages) and [PLUGIN-API-THEMES.md](PLUGIN-API-THEMES.md) (themes) | Changing anything a plugin can call |
| [MCP.md](MCP.md) | The `/mcp` endpoint (`tmuxy mcp`) and its tools | An agent driving a session |
| [PERMISSIONS.md](PERMISSIONS.md) | `permissions.json`: rules that refuse a send into another pane, or have it asked | Changing what an agent may type into another pane |
| [AGENT-INBOX.md](AGENT-INBOX.md) | A spike, off by default: `pane send --inbox` posts to a Claude Code session's inbox socket instead of typing | Sending to agents without keystrokes; the bridge's open questions |

### Security & Constraints

| Document | What it covers | When to read it |
| --- | --- | --- |
| [SECURITY.md](SECURITY.md) | Threat model, optional password auth, loopback by default, known risks (no TLS, file access, run-shell), deployment recommendations | Deploying tmuxy, adding network-facing features, or assessing risk |
| [SANDBOX.md](SANDBOX.md) | `bin/sandbox`: one agent per isolated container, the one-port proxy for the app and Storybook, and `collect`, the checked way work leaves | Running an agent with permissions skipped, or changing what crosses a sandbox's boundary |
| [SECURITY-NETWORK.md](SECURITY-NETWORK.md) | Where the server listens, what it serves, and how to deploy it | Exposing a server beyond the machine it runs on |
| [SECURITY-CONTENT.md](SECURITY-CONTENT.md) | What widgets read (a pointer), session snapshots and hostile pane output | The preview widget, snapshots, anything that renders what a program wrote |
| [SECURITY-WIDGETS.md](SECURITY-WIDGETS.md) | The one file a preview reads, and what a page may do | The preview widget, anything that reads a file for a pane |
| [TELEMETRY.md](TELEMETRY.md) | Every network connection the server, the desktop app, the CLI and the website make: when, to where, what is sent, how to turn it off | Adding anything that talks to the network; answering "does tmuxy phone home?" |
| [NON-GOALS.md](NON-GOALS.md) | What tmuxy intentionally does NOT do (no terminal emulation, no live local scrollback buffer, no local echo, no canvas rendering, etc.) | Before proposing a new feature; understanding design boundaries |

### Testing

| Document | What it covers | When to read it |
| --- | --- | --- |
| [TESTS.md](TESTS.md) | The guidelines for every test type, known coverage gaps, and where a new test belongs | Writing, placing or debugging tests |
| [TESTS-LAYERS.md](TESTS-LAYERS.md) | Every test layer, the CI job that runs it, the local gates, and the tiers (per commit, nightly, before a release) | Reading a CI failure; deciding which layer a test goes in |
| [TESTS-E2E.md](TESTS-E2E.md) | The browser + tmux suites, what their helpers guarantee, the latency gate and the Tauri suite | Writing or fixing an E2E test |
| [TESTS-STORYBOOK.md](TESTS-STORYBOOK.md) | Probes, quarantine, axe; [TESTS-UI-CHECKS.md](TESTS-UI-CHECKS.md), [TESTS-UI-MOTION.md](TESTS-UI-MOTION.md) | New stories |
| [CLI.md](CLI.md) | Every `tmuxy` command and flag, generated from the CLI's own `--help` (`npm run gen:cli-doc`), with companions [CLI-PANE.md](CLI-PANE.md), [CLI-SESSION.md](CLI-SESSION.md), [CLI-SERVER.md](CLI-SERVER.md), [CLI-CONFIG.md](CLI-CONFIG.md) and [CLI-PLUGIN.md](CLI-PLUGIN.md) | Looking up a verb's flags; changing a verb's help text (regenerate, or the lint gate's `policy` step fails) |
| [FEATURES.md](FEATURES.md) | Every capability a user or an agent has, by surface (mouse, menu, keys, CLI, config), with the test that holds it; [FEATURES-TABS.md](FEATURES-TABS.md) and [FEATURES-APP.md](FEATURES-APP.md) hold the rest | Adding or removing a menu item, a binding, a CLI verb or an option; finding where a capability is reachable |
| [INVARIANTS.md](INVARIANTS.md) | The ledger of cross-layer promises, each with the test that holds it; `M` rows in [INVARIANTS-MONITOR.md](INVARIANTS-MONITOR.md) | Fixing a bug on a seam; adding a test for ordering or a race |
| [INVARIANTS-CONNECTION.md](INVARIANTS-CONNECTION.md) | The ledger's `X` rows: the tmux connection and the command router | Fixing a bug in connecting, routing a client's command, or naming a session |
| [INVARIANTS-SERVER-STREAM.md](INVARIANTS-SERVER-STREAM.md) | The ledger's `S` rows: the server's event stream (seqs, the replay ring, reconnects) | Fixing a bug in `GET /events`, replay or a reconnect |
| [INVARIANTS-UI-LIFECYCLE.md](INVARIANTS-UI-LIFECYCLE.md) | The ledger's `U` and `L` rows: UI-mode records, session lifecycle | Fixing a bug in copy mode, resize preview, or restore |
| [INVARIANTS-CLIENT-MODEL.md](INVARIANTS-CLIENT-MODEL.md) | The ledger's client rows: `C` (stream stage), `Q` (command queue and input), `P` (predictions and reconcile) | Fixing a bug in the client's stream, its command queue or keyboard batching, an optimistic op, a placeholder id, or a focus prediction |
| [PERFORMANCE.md](PERFORMANCE.md) | Speed measurement along two independent axes: core + client processing (Axis A) vs transport (Axis B), and the harness for each | Benchmarking, profiling, or investigating latency |
| [PERFORMANCE-RUNNING.md](PERFORMANCE-RUNNING.md) | Running the whole-interaction harness: the throwaway server it requires, `perf:interactions` and `perf:compare` and their flags | Running or changing the perf harness |
| [PERFORMANCE-BASELINE.md](PERFORMANCE-BASELINE.md) | The numbers measured so far, long-session retention, and snapshot costs | Judging whether a measurement regressed |
| [TRACING.md](TRACING.md) | Unified cross-layer action tracing (XState/Effect/Rust/Tauri) into one local NDJSON file: reading it, the redaction boundary | Debugging complex cross-layer issues; reporting a bug with a trace |
| [REPORTING-ISSUES.md](REPORTING-ISSUES.md) | For users: what a bug report needs, how to take a trace slice, what a trace holds and how to check it before sharing | Filing or triaging an issue; answering "is it safe to share my trace?" |
| [TRACING-DESIGN.md](TRACING-DESIGN.md) | The trace file's schema, its instrumentation seams and correlation | Adding instrumentation |
| [CI-TRIAGE.md](CI-TRIAGE.md) | Fast triage workflow for CI failures, with job-to-command mappings and artifact entry points | Investigating red GitHub Actions runs |
| [NIGHTLY-SWEEP.md](NIGHTLY-SWEEP.md) | Why the nightly story sweep kept failing, why a faster in-browser JIT would not have fixed it, and how it and the nightly tmux matrix tell a flake from a defect | A red nightly sweep or tmux matrix |

### Protocols & Rendering

| Document | What it covers | When to read it |
| --- | --- | --- |
| [MOUSE.md](MOUSE.md) | Mouse reports to a program in a pane: the modes it can ask for (1000 to 1003, SGR, SGR-Pixels), where the UI learns them, what it sends | Working on mouse forwarding, hover or pixel positions |
| [RICH-RENDERING.md](RICH-RENDERING.md) | Terminal image protocols (iTerm2, Kitty, Sixel), OSC sequences (hyperlinks, clipboard, notifications), current implementation status | Working on terminal rendering, OSC parsing, or considering rich content features |
| [RICH-RENDERING-CELL-GRID.md](RICH-RENDERING-CELL-GRID.md) | Why every glyph must land on tmux's cell grid, and how widths are kept in agreement | Fonts, wide characters, anything that measures a cell |
| [RICH-RENDERING-TESTING.md](RICH-RENDERING-TESTING.md) | How to try each rich-rendering protocol by hand, and the tests that cover them | Testing images, links or OSC sequences |

## Conventions

- **No project-specific code** in docs. Describe architecture in prose and tables. Reference file paths instead of embedding code snippets (they go stale).
- **Use ASCII diagrams**, not Mermaid. Plain ASCII art in fenced code blocks works everywhere.
- **Uppercase filenames** (e.g., `ARCHITECTURE.md`) to match README.md convention and distinguish docs from code.
- **Cross-reference** related docs with a "Related" section at the bottom of each file.
- **Under 5,000 tokens per file** (bytes / 4), enforced repo-wide by `bin/ci/policy.mjs`. A topic that outgrows it moves whole sections into a companion named after its parent (`TMUX-TAGS.md`, `TESTS-E2E.md`, `STATE-MANAGEMENT-ACTORS.md`), the parent keeps a one-line pointer where the section was, and the guide above lists the companion under its parent. Tables stay unpadded (`| a | b |`); column padding once made up half the bytes of a doc.
