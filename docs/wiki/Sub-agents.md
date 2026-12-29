Hand work to other agents from one agent or a script. Each helper runs in a pane of its own, where you can watch it and type into it.

It works the same for Claude Code, Codex or a shell script, because the commands are plain CLI. tmuxy knows panes, not agents.

## Start a helper

```sh
# in a new pane below yours; the focus stays with you
tmuxy pane run --label tests --focus=false -- claude "Run the unit tests and fix what fails"
```

It prints the new pane's id. The label works anywhere an id does: `-t tests`.

| Option                  | What it does                                               |
| ----------------------- | ---------------------------------------------------------- |
| `--label L`             | Names the pane, for `-t` and the tree                      |
| `--split right\|below`  | Where it goes. Default: below                              |
| `--cwd DIR`             | Where it starts. Default: your directory                   |
| `--focus=false`         | Leave the focus with you                                   |
| `--wait`                | Return when the command exits, with its status             |

The agent starts in whatever permission mode its own settings give it. To change that, pass its own flag after `--`.

## Wait for it

A one-shot agent exits when it is done, so wait for the command:

```sh
tmuxy pane run --wait --for 20m -- claude -p "Run npm test and summarize what fails"
```

An interactive one stays open. Give it its next task and wait for that turn:

```sh
tmuxy pane send -t tests --wait "Fix the two failing tests" Enter
```

You allow the send on the helper's pane first (see [[Send Permissions]]). It returns when the helper has finished, and exits 5 if it never starts, stops at a prompt, fails or is replaced.

To look without waiting, read the state of every pane:

```sh
tmuxy pane list --json   # each pane's "state": working, needs-input, idle, error
```

## Get the answer

An agent says what it did with `report`, from inside its own pane:

```sh
tmuxy pane report "Fixed 3 failing tests in auth. Two were stale snapshots."
echo "long text" | tmuxy pane report -
```

Whoever started it reads it back:

```sh
tmuxy pane report -t tests
```

A report is what the pane said through tmuxy, not proof. It is at most 64 KiB and stays until the pane writes another, so check its time if you reuse a pane. It survives scrollback and a cleared screen, which a capture does not.

## A worked example

You are in an agent pane. You want a helper to fix the tests while you carry on.

1. Start the helper. Tell it how to report.

   ```sh
   tmuxy pane run --label tests --focus=false -- claude \
     "Run npm test. Fix failing tests. When done, run: tmuxy pane report '<one paragraph: what you changed>'"
   ```

2. Watch it in the tree. When its spinner stops, read the report.

   ```sh
   tmuxy pane report -t tests
   ```

3. Look at the helper's pane if you doubt it. Close it when you are done.

   ```sh
   tmuxy pane capture tests --trim | tail -20
   tmuxy pane kill tests
   ```

## Bring a helper back

Agents keep their own sessions. After one exits or crashes, resume it in its pane: `claude --resume` or `codex resume`.

## See also

- [[AI Agents]]
- [[Scripting with the CLI]]
- [[Send Permissions]]
- [[MCP]]
