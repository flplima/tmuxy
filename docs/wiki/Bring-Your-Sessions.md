You have work open in another tool and want to try tmuxy. This page says what moves, what doesn't, and how to leave again if you don't like it.

## If you already use tmux

There is nothing to move. tmuxy can show the tmux server you have, with everything still running.

- **Desktop app:** open the session menu and pick **my tmux** under _Servers_. From a pane, `tmuxy connect default` does the same.
- **Web:** start it with `TMUX_SOCKET=default tmuxy server`.
- **A remote box:** run `tmuxy connect` and type the host. It needs SSH and tmux 3.2 or newer there, nothing else.

[[Coming from tmux]] covers keys and your `~/.tmux.conf`.

## If you use something else

A running program can't move from one tool to another. It belongs to the server that started it. So don't move it. Let it finish where it is, and start the next thing in tmuxy.

| What you have                        | How it comes along                                    |
| ------------------------------------ | ----------------------------------------------------- |
| Your shell, aliases, history and SSH | They already work. A pane is a normal shell           |
| A project folder                     | One tmuxy session for each: `tmuxy session new`       |
| A coding agent's conversation        | The agent keeps it. Resume it in a pane               |
| Tabs and splits                      | You make them again, by hand or with the script below |
| Keys and colours                     | See [[Keybindings]] and [[Themes and Appearance]]     |
| A running program                    | It stays where it is until it ends                    |

### Your projects in one go

Open tmuxy first, then run this in one of its panes, with your own folders:

```bash
# One session per project. A name that is taken changes nothing.
tmuxy session new api  --cwd ~/code/api
tmuxy session new site --cwd ~/code/site

# This one starts Claude Code on the last conversation it had in that folder.
tmuxy session new docs --cwd ~/code/docs -- claude --continue
```

They start in the background. `prefix g` jumps between them.

Inside a session, `tmuxy tab create logs` adds a tab, and `tmuxy pane run -- npm test` runs a command in a new split. You only do this once: tmuxy saves each session's shape and brings it back after a reboot. Programs come back typed at the prompt, for you to run. See [[Tabs and Sessions]].

## What your tool calls it

| You're used to               | In tmuxy   | More                        |
| ---------------------------- | ---------- | --------------------------- |
| window, tab                  | tab        | [[Tabs and Sessions]]       |
| pane, split, block           | pane       | [[Panes Groups and Floats]] |
| session, workspace           | session    | [[Tabs and Sessions]]       |
| popup, floating pane         | float      | [[Panes Groups and Floats]] |
| layout file, session restore | snapshot   | [[Tabs and Sessions]]       |
| agent status, attention      | pane state | [[AI Agents]]               |

There is a page with the keys side by side for [[tmux|Coming from tmux]], [[zellij|Coming from zellij]], [[herdr|Coming from herdr]] and [[Rex|Coming from Rex]].

## Try it without moving in

You don't have to pick one. tmuxy runs next to what you use now, on a tmux socket of its own. Take one small project, use it there for a day, and keep the rest where it is.

## Leaving is easy too

Quit tmuxy and your sessions are still there, in plain tmux:

```bash
tmux -L tmuxy attach
```

Nothing to export. [[What tmuxy Leaves in tmux]] shows what stays behind and how to clean it up.

## See also

- [[Quick Start]]
- [[Desktop or Web]]
- [[FAQ]]
