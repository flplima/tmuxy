> Paste this page into your coding agent and it can set itself up.

How to run coding agents in tmuxy so you can see which one needs you, and how to give them the CLI.

## Which Claude Code session is waiting for me?

When Claude Code asks for permission, a warning triangle shows up on its pane and its tab. Click the tab to go there, or press `prefix U` to jump to the most urgent pane in any session. There is nothing to install.

Codex, Antigravity, Gemini CLI, Aider, Cursor's agent, Amp, OpenCode, Pi and Crush work the same way: tmuxy [reads their screens](#how-tmuxy-knows).

## Why tmuxy for agents

Agents already love tmux. Each one gets a pane. You see them all at once, scroll them, and type into them when they ask.

tmuxy adds three things on top:

- **A state per pane.** Working, waiting for you, failed. It shows on the pane header, the tab and the tree.
- **A CLI an agent can drive.** Split, run, capture, wait. Every command takes `--json` and has exit codes.
- **A question before one agent types into another pane.** See [[Send Permissions]].

## Teach your agent the CLI

```sh
tmuxy skill
```

This prints the agent guide: the CLI cheat sheet, the safety rules and the script contract. Tell your agent to run it, or save it as a skill so it loads by itself:

```sh
# Claude Code
mkdir -p ~/.claude/skills/tmuxy && tmuxy skill > ~/.claude/skills/tmuxy/SKILL.md

# Codex
mkdir -p ~/.agents/skills/tmuxy && tmuxy skill > ~/.agents/skills/tmuxy/SKILL.md
```

Save it again after you upgrade tmuxy.

## What each state means

The state sits in the pane's `@tmuxy-pane-state` option. Anything can set it:

```sh
tmuxy pane state working     # also: needs-input, error, unread, idle, clear
tmuxy pane state explain     # where this pane's state came from
```

| State         | Mark                             | Means                             |
| ------------- | -------------------------------- | --------------------------------- |
| `needs-input` | warning triangle                 | A question only you can answer    |
| `error`       | circled x                        | Something failed                  |
| `unread`      | a dot                            | A result nobody has looked at yet |
| `working`     | spinner                          | Busy                              |
| `idle`        | none, the program's icon returns | Stopped or waiting at its prompt  |

A pane that never declared a state has no mark. Closing a `working` or `needs-input` pane asks first. Turn that off with `set -g @tmuxy-confirm-close off`.

A program can also declare its own state in its output, with the OSC 7501 escape sequence. See [[Rich Rendering and Previews]].

## How tmuxy knows

tmuxy reads the screen of a pane that runs a coding agent, every 1.5 seconds. The pane's command must be one of `claude`, `codex`, `agy`, `antigravity`, `gemini`, `aider`, `cursor-agent`, `amp`, `opencode`, `pi` or `crush`. An agent started through `node` or `python3` is found by its script name.

| On screen                                                              | State         |
| ---------------------------------------------------------------------- | ------------- |
| An approval dialog (a numbered menu, a question over "Yes", a `(y/n)`) | `needs-input` |
| Changed since the last look                                            | `working`     |
| Unchanged for about 4.5 seconds                                        | `idle`        |

It is a reading, so it can be wrong. A long silent step reads as `idle`, and a spinner at the prompt keeps a pane `working`. The rules never say that something failed.

An agent that says its own state is never overruled. If yours runs commands on its lifecycle events (Claude Code and Codex call them hooks), let them run `tmuxy pane state working`, `needs-input` or `idle`. tmuxy then corrects it only for what hooks miss: a dialog on screen, or a Claude Code turn you cancelled with Esc.

### Coming from 0.1.16 or older

`tmuxy agent` is gone, with the hooks it installed. Hooks it left in your agents' config do nothing now. To clean up, delete the entries that run `tmuxy agent hook` from `~/.claude/settings.json`, `~/.codex/hooks.json` and `~/.gemini/config/hooks.json`.

### Your own rules

To add your own rules, put a `<agent>.toml` file in `~/.config/tmuxy/agents/`. It can name a pane command with `command`, and holds `[[rule]]` entries. Each has a `match` regex and a `state` (`needs-input`, `working`, `idle` or `error`).

```toml
# ~/.config/tmuxy/agents/myagent.toml
command = "myagent"

[[rule]]
match = "Proceed\\? \\[y/N\\]"
state = "needs-input"
```

The first rule that matches the bottom of the screen wins. Files are read again every 10 seconds. A file naming a bare interpreter such as `node` is refused.

A state set by `tmuxy pane state`, by the program or by a send's question is never overwritten by the rules. Ask why a pane has its state with `tmuxy pane state explain`.

## Find the pane that needs you

| Key        | Menu                                | What it does                                                                                   |
| ---------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| `prefix A` | View, Activity                      | Open the activity inbox: every pane that declared a state, in every session, most urgent first |
| `prefix U` | View, Go to the Pane That Needs You | Jump to the most urgent pane                                                                   |

The status line also shows counts of panes in `needs-input` and `error`, across every session. Click it to go to that pane, or to open the inbox when there are several. Your phone can push a notice for the same events. See [[Phone and Tablet]].

## Rules agents must follow

These are in the skill. Hold your agent to them.

1. Never run a raw mutating `tmux` command. It can crash tmux while tmuxy is attached. Use `tmuxy pane`, `tmuxy tab` and `tmuxy run`.
2. Read-only `tmux` is fine, like `display-message -p` or `list-panes`.
3. Never use `new-window` or `neww`. Use `tmuxy tab create`.
4. Run anything long (a dev server, a watcher, a test suite) in a labelled pane, not a hidden background job: `tmuxy pane run --label dev -- npm run dev`.
5. Wait, don't poll: `tmuxy pane run --wait -- npm test`. See [[Scripting with the CLI]].
6. Before something costly or irreversible, ask: `tmuxy pane ask "Deploy to prod?" --choice deploy --choice wait`.
7. Close only panes you opened.

## Tell your agent

Paste this into your project's `AGENTS.md` or `CLAUDE.md`:

```markdown
## tmuxy

This shell runs inside tmuxy. Run `tmuxy skill` for the full guide.

- Never run a mutating raw `tmux` command, and never `new-window`.
  Use `tmuxy pane`, `tmuxy tab` and `tmuxy run`.
- Run long jobs in a labelled pane: `tmuxy pane run --label dev -- npm run dev`.
- To wait for a command: `tmuxy pane run --wait -- npm test`. Do not poll.
- Use `--json` on query commands.
- Ask before anything costly: `tmuxy pane ask "Deploy?" --choice yes --choice no`.
- Typing into another pane asks the user first. Do not try to get around it.
```

## An experiment

An agent inbox bridge exists as a spike. It is off by default (`@tmuxy-send-inbox`). Skip it unless you are curious.

## See also

- [[Sub-agents]]
- [[MCP]]
- [[Send Permissions]]
- [[Security]]
