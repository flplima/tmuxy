# Sub-agents in panes

An agent (or a script) that hands work to other agents runs each one in a pane of its own tab, then waits on their states rather than reading their screens. Two verbs do it, both in Rust (`tmuxy-verbs/src/agents/`), so any orchestrator gets the same ones: Claude Code, Codex, a shell script.

## Spawn

`tmuxy agent spawn` starts an agent in a new pane of the caller's tab, with its task, and prints the pane's id (`spawn.rs`).

| Option | What |
| --- | --- |
| `--agent claude\|codex\|gemini\|cmd` | the agent; `cmd` runs the command after `--` as it is |
| `--prompt TEXT`, `--prompt-file F` | the task, up to 256 KiB |
| `--label L` | names the pane for `agent wait`, `-t` and the tree; refused when a pane already has it |
| `--place stack\|split\|<plugin>.<layout>` | a new full-width row of the tab, made a collapsible stack (the default); a split below the caller; or a row the plugin's layout arranges with the rest of the tab ([PLUGIN-API-LAYOUTS.md](PLUGIN-API-LAYOUTS.md)), refused when no installed plugin has it |
| `--focus` | moves the focus to the new pane; without it the focus stays with the caller |
| `--permission-mode M` | passed to the agent as written; see below |
| `--cwd DIR` | where it starts; default: the caller's directory |

The pane is always in the caller's tab: spawn needs `TMUX_PANE` and refuses to run outside a pane.

**How each agent takes its task.** Claude Code and Codex take it as the last argument, after `--`, so a task that starts with `-` is not read as an option. Gemini CLI takes it after `--prompt-interactive`, which keeps the session open.

**Permissions.** Spawn adds no permission flag of its own, ever. With `--permission-mode` the caller names one, and it is passed under the agent's own option (Claude Code's `--permission-mode`, Codex's `--ask-for-approval`, Gemini CLI's `--approval-mode`), as one word. Without it, the agent starts in whatever mode its own settings give it.

**The command line.** It runs through a wrapper script in a private temporary directory (mode 0700), which removes itself and then becomes the agent, as `pane run` does. The task never goes through tmux's command parser, so quotes, `;` and `#{}` reach the agent as written.

**Tags** on the new pane:

| Option | Value |
| --- | --- |
| `@tmuxy-spawned-by` | the caller's pane id |
| `@tmuxy-agent` | `claude`, `codex`, `gemini`, or the program `cmd` ran |
| `@tmuxy-label` and the pane title | the label, when one was given |

A report sets one more, `@tmuxy-report-at`: when it was written, in Unix seconds.

## Start

`tmuxy agent start <label> [spawn's options] [--for 60s]` is spawn by name that returns once the agent is ready (`start.rs`): once its pane has a state. An agent with tmuxy's hooks sets one when its session starts, one without hooks gets one from the screen rules, and any program can declare its own with `tmuxy pane state`. It prints `<pane> <label> <state>`, or with `--json` adds `state` to spawn's answer.

| Outcome | Exit |
| --- | --- |
| the pane has a state | 0 |
| the pane went away first: the agent exited | 1 |
| no state within `--for` | 1; the agent keeps running, and the message names its pane |

Ready is any state, `needs-input` included: an agent that opens on a trust or login prompt is ready, and waiting for you. Check the `state` in the answer before handing it work. Exited and timed out are both exit 1; the message (or a following `agent wait`) tells them apart.

An agent that never gets a state (no hooks installed, no screen rule for it) always waits out `--for`; spawn it instead.

## Revive

The hooks of Claude Code and Codex record the session a pane runs: on a session's start and on each prompt, `@tmuxy-agent-session` becomes `<agent>:<session id>`, from the event's own JSON (`session.rs`). `tmuxy agent revive <pane>` resumes it in place once the agent has exited: it respawns the pane with `claude --resume <id>` (or `codex resume <id>`), and a shell after it, in the pane's directory.

| Rule | Why |
| --- | --- |
| only the agent's kind and the id are kept, never a command line | any process of the same user can write a pane option; a command revive ran as written would be one anyone could plant |
| the id must be a UUID, checked when recorded and again when read | an event's JSON is input like any other: `; rm`, `#(…)` or a newline never reach an option or a command |
| the command comes from revive's own table of agents | the recorded kind only picks an entry |
| a live pane is revived only when it is a shell with no child process at all; anything else is refused, naming what runs | revive respawns the pane, which kills its process and every job under it, a stopped editor included |
| a live pane on a server reached over SSH is refused | its process ids are the other host's, so its jobs cannot be listed here |
| the record is taken off when the session ends normally (`SessionEnd`) | revive is for an agent that was killed or crashed; a pane reused for something else must not resume an old conversation |

A shell that keeps a helper process at its prompt (a prompt theme's status daemon) always has a child, so revive refuses there; quit the shell or close the pane, and revive the dead pane. The pane menu (a pane header's right-click) offers "Revive Agent Session" when `tmuxy agent revive --check` says the pane can be revived, asked when the menu opens, and runs the same revive through the bundled `agent-revive` script, so the menu never does what the CLI refuses. Its answer is left on the pane as `@tmuxy-revivable`, a display hint only: it can be stale until the menu opens again, and a revive clears it. Nothing reads an agent's files: the id is the one the hook was handed. The record is a claim like any pane option: a process of the same user could plant another valid id and pick which of its own conversations a revive resumes.

## Fork

`tmuxy agent fork <pane> [--branch B]` carries a pane's conversation on in a new worktree and tab, as a fork (`fork.rs`): Claude Code's `claude --resume <id> --fork-session`, which leaves the original conversation as it is. The session is the one the hooks recorded, validated as for revive, and the command comes from the same table. The worktree is made by `checkout.rs`, in the repository the pane is in, on `fork-<first part of the id>` unless `--branch` names one; the tab is named after the branch. The fork starts on the commit the pane's worktree is on, with its uncommitted work: each changed tracked file is copied as it is (a deleted one deleted). The changes are listed by file stat (`git diff-index`) and copied with no `git apply`, so no attribute or filter the repository names runs, and nothing is written through a symlink in the fork. Untracked files come too only with `--untracked`. Only regular files inside the worktree are copied; anything else is left behind and named. If the fork's `claude` exits with an error (a conversation it cannot find, say), the tab says so and keeps a shell. Claude Code looks a session id up in the current project, its git worktrees and then every other project, so a worktree of the same repository finds it. Codex has no fork here.

## Wait

`tmuxy agent wait <pane>...` waits for panes, by id or label, to change to a state: `idle`, `needs-input`, `error`, `done` or `exited`; by default any but working. The first pane that gets there ends the wait, or every one with `--all`. A pane that goes away ends it with exit 3, unless `exited` was asked for. `--for` gives up with exit 1.

It reads `@tmuxy-pane-state` every 250 ms for the first 10 s, then every second (`wait.rs`). A state reached before the first read, or one that came and went between two reads, is not seen; `--now` counts a pane already in a wanted state. A per-pane change counter, bumped by every writer of the state, would close that gap; it is not written yet.

## Report

`tmuxy pane report <text>` (or `-` for stdin) is how an agent says what it did, for whoever started it (`tmuxy-verbs/src/report_cli.rs`). `tmuxy pane report -t <pane>` reads it back, and `agent wait --json` includes it with each pane's state. A report is what the pane said through tmuxy, not proof: any process of the same user can write the file. It stays until the pane writes another, so one from an earlier turn may still be there: compare its `at` with when the turn began. It survives scrollback and a cleared screen, which a capture does not, and a collapsed stack row is one line tall, so its capture shows almost nothing anyway.

| Rule | Why |
| --- | --- |
| only the pane itself writes its report; `-t` only reads | the shell checks the caller is a process of that pane, as for `restore-cmd` |
| kept in the state dir, `reports/<socket path>/<pane>.txt`, mode 0600 in 0700 directories | a report can say anything the agent saw; two servers sharing a socket name keep apart |
| at most 64 KiB | a summary, not a log |
| counts only while `@tmuxy-report-at` is on the pane | the option goes with the pane, so a pane id a later server hands out again never shows an old report |

## Tests

`spawn_tests.rs` holds each agent's command line, the permission rule (no flag unless named, and only one word), the wrapper's quoting, the placement and the tags. `wait_tests.rs` holds the wait. `tests/21-agent-states.test.js` (the wait) and `tests/21-agent-spawn.test.js` (the spawn) run them through the CLI against a real tmux: a `cmd` agent spawned from a pane lands in its tab as a stack row with its tags and header, the focus stays, its task arrives intact, and a taken label is refused. A spawned child writes its report from inside its pane; the orchestrator reads it as text and JSON and gets it from `agent wait --json`, while a write from outside the pane, or one with `-t`, is refused. `agent fork` (in `tests/24-agent-fork.test.js`) opens a recorded conversation as a fork in a new worktree and tab of a throwaway repository, again with a fake `claude`. `tests/25-agent-lifecycle.test.js` holds the lifecycle: `agent revive` resumes a session a hook event recorded, in a fake `claude` on a PATH set for the test server only, and refuses while it runs, and a hostile session id is never recorded. `agent start` returns with the state a child declares a second in, fails for a child that exits at once, and gives up on `--for` with the child left running.
