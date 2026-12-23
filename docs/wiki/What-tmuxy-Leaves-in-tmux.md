You can quit tmuxy, or uninstall it, and your sessions stay in tmux. This page shows how to check that, what tmuxy leaves behind, and how to clean it up.

## Check it yourself

1. Open tmuxy and start something slow, like `sleep 600`.
2. Quit tmuxy.
3. In any terminal, run `tmux -L tmuxy attach`.

Your panes are there, at your terminal's size, and the program is still running. `-L tmuxy` is there because tmuxy uses a tmux socket of its own. If you pointed tmuxy at your own server, it is a plain `tmux attach`.

_The resizing is on main, not in a release yet. In 0.1.15 the windows keep the size tmuxy gave them, until you run `tmux -L tmuxy set-option -w window-size latest` in each one. The same goes for windows left by a tmuxy that crashed._

The first line of each tab is blank. That is where tmuxy draws the pane header. To take it away, run `tmux -L tmuxy set-option -wu pane-border-status` in that window.

A reboot is different. It ends your tmux sessions, with or without tmuxy. Files last, processes don't.

## What you see in plain tmux

| In tmuxy                            | In plain tmux                                        |
| ----------------------------------- | ---------------------------------------------------- |
| tab                                 | a window                                             |
| pane                                | a pane                                               |
| floating pane                       | a window of its own, next to your tabs               |
| pane group                          | the pane you had in front, in its place              |
| the other panes of a group          | one window each, in a session called `__tmuxy_stash` |
| sidebar                             | a window of its own                                  |
| tab names, layouts, working folders | the same: tmux keeps them                            |

To bring a pane of a group back next to your tabs:

```bash
# See what is parked. The window called "stash" is only a placeholder.
tmux -L tmuxy list-windows -t __tmuxy_stash

# Move window 2 of the stash to the session "tmuxy"
tmux -L tmuxy move-window -s __tmuxy_stash:2 -t tmuxy:
```

## What tmuxy writes into tmux

Everything is a normal tmux option you can read. The names start with `@tmuxy-`. tmux keeps options that start with `@` for programs like this one, and does nothing with them itself.

```bash
tmux -L tmuxy show-options -g | grep '^@tmuxy'        # settings, for the whole server
tmux -L tmuxy show-options -w -t tmuxy:1              # one window
tmux -L tmuxy show-options -p -t %0                   # one pane
```

- **Settings**, like `@tmuxy-animations on`. They come from the config file.
- **What a window is:** `@tmuxy-window-type float`, plus its size.
- **What a pane is doing:** `@tmuxy-group-id g0` for a group, `@tmuxy-pane-state working` for an agent.

The full list is in [docs/TMUX-TAGS.md](https://github.com/flplima/tmuxy/blob/main/docs/TMUX-TAGS.md).

## If you used your own tmux server

By default tmuxy never touches your own tmux server. If you connected it to that server, it also changed some of tmux's own options there:

- **For the whole server:** `escape-time 0`, `exit-empty off`, `focus-events on`, `set-clipboard off`, `history-limit 100000`, extra `terminal-overrides`, and aliases that start with `tmuxy-`.
- **For the session it showed:** `mouse on` and `set-titles on`.
- **For each window:** `pane-border-status` and `pane-border-format`, which make the blank first line. In 0.1.15, or after a crash, also `window-size`, `aggressive-resize`, `allow-passthrough` and `allow-rename`.
- **For the panes of a group:** `remain-on-exit on`, so a pane whose program ends stays there and says it is dead. Close it with `kill-pane`.
- **In tmux's environment:** `TMUX_BIN` and four variables that start with `TMUXY_`.

Your keys, prefix, status line and hooks stay as they were. These changes live in the running server, not in your files, so they are gone the next time the tmux server starts.

## Clean it up

On tmuxy's own socket, one command ends the server and everything in it. **It also ends the programs running there.**

```bash
tmux -L tmuxy kill-server
```

To keep the sessions and remove only the `@tmuxy-` options, quit tmuxy first, then run this. For your own server, set `T="tmux"`.

```bash
T="tmux -L tmuxy"
for w in $($T list-windows -a -F '#{window_id}'); do
  for o in $($T show-options -w -t $w | grep -o '^@tmuxy[^ ]*'); do $T set-option -wu -t $w $o; done
done
for p in $($T list-panes -a -F '#{pane_id}'); do
  for o in $($T show-options -p -t $p | grep -o '^@tmuxy[^ ]*'); do $T set-option -pu -t $p $o; done
done
for o in $($T show-options -g | grep -o '^@tmuxy[^ ]*'); do $T set-option -gu $o; done
```

If you open tmuxy again after that, your floats show up as tabs, because the option that marked them is gone.

## Files on your disk

| Where                                                                         | What                                            |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| `~/.config/tmuxy`                                                             | your config and themes                          |
| `~/.local/share/tmuxy`                                                        | tmuxy's own defaults, themes and scripts        |
| `~/.local/state/tmuxy` (Linux), `~/Library/Application Support/tmuxy` (macOS) | saved session layouts, plugins, the trace       |
| `~/.local/bin/tmuxy`                                                          | the `tmuxy` command, written by the desktop app |

`tmuxy config paths` lists every one of them on your machine.

Before you uninstall, take back what you asked tmuxy to add elsewhere:

```bash
tmuxy agent uninstall     # the hooks in Claude Code, Codex and others
tmuxy server uninstall    # the background service, if you installed it
```

On a Mac, `brew uninstall --zap --cask tmuxy` removes the app and these folders.

## See also

- [[Coming from tmux]]
- [[Tabs and Sessions]]
- [[Configuration]]
