# Plugin guards

A companion of [PLUGINS.md](PLUGINS.md): the `[[guards]]` table.

```toml
[[guards]]
id = "unpushed"
on = "tab.close"                 # "pane.close" | "tab.close"
command = ["bin/check-close"]    # an argv inside the plugin, like an action's
```

A guard lets a plugin object before a pane or a tab closes: a git plugin
names the commits a tab's repository has not pushed. It runs **automatically,
every time** `tmuxy pane kill` (`pane.close`), `tmuxy tab kill` (`tab.close`),
MCP's `pane_kill` (`pane.close`) or the app (a pane's or a float's ✕, the
menus, a tab's close, a typed `kill-pane` or `kill-window`) is about to close
something, beside the busy-pane check and under the same switches: `--force`
(MCP `force`) and `@tmuxy-confirm-close off` skip it. So the gate lists guards in a section of
their own, and an update that adds or changes one asks again.

The command runs in the plugin's directory with an action's environment, plus
`TMUXY_GUARD_EVENT` and, for `tab.close`, `TMUXY_TARGET_TAB`; its context
lists every pane the close would end (contract in
[PLUGIN-API.md](PLUGIN-API.md#guards)). Its stdin is empty. **Exit 0** lets the
close go on; **exit 1** objects, with its stdout (trimmed, at most three lines
and 300 characters) as the reason, or "<plugin> objects" when it printed
nothing. Any other exit, a command that does not start, and one still running
after **3 seconds** (killed, with what it started) object too, as "<plugin>:
could not check (…)": a guard that could not look is no yes. Every guard runs
at once, so several cost one timeout. The CLI and MCP name each objection with
its `[plugin:guard]` in one refusal beside the busy panes; each run goes to
the plugin's log. `tmuxy plugin guard <event> <target> [--json]` runs them by
hand and exits 1 when one objects (`packages/tmuxy-core/src/plugins/guards.rs`).

**In the app.** The inventory names the closes each plugin guards, so a close
no plugin guards goes at once, with no round trip. One that some plugin
guards is held while the server runs them (`run_close_guards`), the close
dialog saying it is asking plugins; then, with no objection and no busy pane,
it closes. Otherwise the dialog lists each objection with its
`[plugin:guard]` beside the busy panes: Enter closes, Escape keeps. A call
that fails or never answers is one objection, "plugins: could not check (…)".

**Limits.** A guard is a courtesy, not a lock: a raw `tmux kill-pane`, a
shell's `exit`, and a close of several panes or tabs at once (`kill-pane -a`,
`kill-session`) run no guards. The in-browser guests have no plugins and ask
none.
